<#
.SYNOPSIS
  One-run installer for the TWD document system on the office server PC (Windows 10/11).

.DESCRIPTION
  Does deploy/README.md sections 1-8 in one go, and can be run again safely (it
  is also how the app is updated: get the new code into this folder, run it again).

  Before running it:
    - The code is in <base>\current, for example C:\TWD-App\current (this script
      lives in <base>\current\deploy\windows). No spaces in the path, not under C:\Users.
    - Installed: Node.js 22 LTS, PostgreSQL 17 (EDB installer), ClamAV (x64 .msi).
    - In <base>\tools: caddy.exe and WinSW-x64.exe (downloaded by you).
    - The backup drive is plugged in.

  What it sets up:
    - Sleep and hibernate off (on mains power).
    - <data root>\Uploads, Scanner, Logs, private to SYSTEM, Administrators and the app's service account.
    - Virus signatures (freshclam).
    - PostgreSQL: local connections only, the "twd" role and database (never a superuser).
    - .env.local with generated passwords (never printed), npm ci, npm run build.
    - Services that start with Windows, with nobody signed in:
        twd-app  the application on 127.0.0.1:3000, runs as NT SERVICE\twd-app, waits for PostgreSQL
        caddy    HTTPS on the server's LAN address (https://<name>)
    - Firewall rules, this PC's name lookup and certificate trust, a desktop shortcut.
    - Scheduled tasks: virus signature updates, daily health check, nightly backup.
    - <base>\client-setup: a folder to copy to the GM's PC (certificate, name, shortcut).

  It does NOT move the data from Supabase (deploy/README.md section 10). While the
  database is still empty the app service is installed but left stopped.

  Afterwards run deploy\windows\verify.ps1, restart the PC, and run verify.ps1 again.

.PARAMETER ServerName
  The name people type in the browser. Default twd-docs.
.PARAMETER ServerAddress
  This PC's reserved LAN address. Detected when omitted.
.PARAMETER OfficeNetwork
  The office network allowed through the firewall, e.g. 192.168.1.0/24. Derived when omitted.
.PARAMETER DataRoot
  Private data folder. Default D:\TWD-Repository when D: is a fixed NTFS drive, else C:\TWD-Repository.
.PARAMETER BackupRoot
  Folder on the external backup drive. Default E:\TWD-Backups.
.PARAMETER BackupActorId
  User id of an active TWD Admin, recorded against each nightly backup. Only possible
  once the data has been moved; until then the backup task is not registered.
#>
param(
	[string] $ServerName,
	[string] $ServerAddress,
	[string] $OfficeNetwork,
	[string] $DataRoot,
	[string] $BackupRoot,
	[string] $BackupActorId,
	[string] $ToolsDirectory,
	[string] $ClamAvDirectory = "C:\Program Files\ClamAV",
	[switch] $Yes
)

$ErrorActionPreference = "Stop"
$ServiceName = "twd-app"
$ServiceAccount = "NT SERVICE\twd-app"
$AppDirectory = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Base = Split-Path -Parent $AppDirectory
if (-not $ToolsDirectory) { $ToolsDirectory = Join-Path $Base "tools" }
$ServicesDirectory = Join-Path $Base "services"
$ClientDirectory = Join-Path $Base "client-setup"
$SettingsFile = Join-Path $ServicesDirectory "install-settings.json"
$Problems = New-Object System.Collections.Generic.List[string]
$Notes = New-Object System.Collections.Generic.List[string]
$StepNumber = 0
$StepCount = 11

function Step([string] $Text) {
	$script:StepNumber++
	Write-Host ""
	Write-Host ("== {0}/{1} {2}" -f $script:StepNumber, $StepCount, $Text) -ForegroundColor Cyan
}
function Ok([string] $Text) { Write-Host "   OK    $Text" -ForegroundColor Green }
function Note([string] $Text) { Write-Host "   NOTE  $Text" -ForegroundColor Yellow; $Notes.Add($Text) }
function Problem([string] $Text) { Write-Host "   FAIL  $Text" -ForegroundColor Red; $Problems.Add($Text) }
function Stop-Install([string] $Text) {
	Write-Host ""
	Write-Host "INSTALL STOPPED: $Text" -ForegroundColor Red
	Write-Host "Fix the cause, then run install.ps1 again. Steps already done are safe to repeat."
	try { Stop-Transcript | Out-Null } catch { }
	exit 1
}
function Ask([string] $Question, [string] $Default) {
	$answer = Read-Host ("   {0} [{1}]" -f $Question, $Default)
	if ([string]::IsNullOrWhiteSpace($answer)) { return $Default }
	return $answer.Trim()
}
function Confirm([string] $Question) {
	if ($Yes) { return $true }
	$answer = Read-Host "   $Question (Y/N)"
	return ($answer -match "^(y|yes)$")
}
function Invoke-Checked([string] $File, [string[]] $Arguments, [string] $What) {
	& $File @Arguments
	if ($LASTEXITCODE -ne 0) { Stop-Install "$What failed (exit code $LASTEXITCODE). See the messages above." }
}
function Set-Acl-Private([string] $Path, [string[]] $Extra) {
	# Inherited entries (Users, Authenticated Users) removed; SYSTEM and Administrators keep full control.
	$grants = @("*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F") + $Extra
	& icacls.exe $Path /inheritance:r /grant:r @grants | Out-Null
	if ($LASTEXITCODE -ne 0) { Stop-Install "Could not set the permissions on $Path." }
}
function Wait-ServiceGone([string] $Name) {
	for ($i = 0; $i -lt 30; $i++) {
		if (-not (Get-Service -Name $Name -ErrorAction SilentlyContinue)) { return }
		Start-Sleep -Seconds 1
	}
	Stop-Install "The old $Name service is still being removed. Close services.msc (it holds services open), then run install.ps1 again."
}
function Get-NetworkCidr([string] $Address, [int] $Prefix) {
	$bytes = [Net.IPAddress]::Parse($Address).GetAddressBytes()
	[Array]::Reverse($bytes)
	$value = [uint64][BitConverter]::ToUInt32($bytes, 0)
	$all = [uint64]4294967295
	$mask = if ($Prefix -eq 0) { [uint64]0 } else { ($all -shl (32 - $Prefix)) -band $all }
	$network = [BitConverter]::GetBytes([uint32]($value -band $mask))
	[Array]::Reverse($network)
	return ("{0}/{1}" -f ([Net.IPAddress]::new($network)).ToString(), $Prefix)
}
function Read-EnvFile([string] $Path) {
	$values = @{}
	if (Test-Path -LiteralPath $Path) {
		foreach ($line in [IO.File]::ReadAllLines($Path)) {
			if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') { $values[$Matches[1]] = $Matches[2].Trim().Trim('"') }
		}
	}
	return $values
}
function Write-EnvFile([string] $Path, [hashtable] $Managed, [string[]] $KeepIfSet) {
	# Changes only the keys this installer manages; every other line (comments,
	# cut-over values, anything an operator added) is kept as it is.
	$lines = New-Object System.Collections.Generic.List[string]
	$done = @{}
	$existing = Read-EnvFile $Path
	if (Test-Path -LiteralPath $Path) {
		foreach ($line in [IO.File]::ReadAllLines($Path)) {
			if ($line -match '^\s*([A-Z0-9_]+)\s*=' -and $Managed.ContainsKey($Matches[1])) {
				$key = $Matches[1]
				if ($done.ContainsKey($key)) { continue }
				if ($KeepIfSet -contains $key -and $existing[$key]) { $lines.Add($line) }
				else { $lines.Add("$key=$($Managed[$key])") }
				$done[$key] = $true
			} else { $lines.Add($line) }
		}
	} else {
		$lines.Add("# Written by deploy/windows/install.ps1. Holds the database password: never copy or commit it.")
	}
	foreach ($key in $Managed.Keys | Sort-Object) {
		if (-not $done.ContainsKey($key)) { $lines.Add("$key=$($Managed[$key])") }
	}
	[IO.File]::WriteAllLines($Path, $lines, (New-Object Text.UTF8Encoding $false))
}
function Quote([string] $Path) { return '"' + $Path.Replace("\", "/") + '"' }

# ===========================================================================
Write-Host "TWD document system - server install" -ForegroundColor Cyan
Write-Host "Application folder: $AppDirectory"

Step "Checking this PC and the installed programs"
$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
	Stop-Install "Run this from PowerShell opened with 'Run as administrator'."
}
if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") { Stop-Install "This needs 64-bit Windows on an Intel/AMD processor." }
if (-not (Test-Path (Join-Path $AppDirectory "package.json"))) { Stop-Install "$AppDirectory does not look like the TWD application folder." }
if ($Base -match "\s" -or $Base.Length -le 3) { Stop-Install "Put the application in a folder like C:\TWD-App\current (no spaces, not a drive root). It is in $AppDirectory." }
if ($AppDirectory -like "$env:SystemDrive\Users\*") { Stop-Install "The application is under C:\Users, which the service cannot read. Move it to C:\TWD-App\current." }
if (Test-Path "C:\TWD-Test") { Stop-Install "The Windows TEST install (C:\TWD-Test) is still on this PC. Close its window and run its cleanup.bat first: it uses the same database name." }
New-Item -ItemType Directory -Path $ServicesDirectory, $ToolsDirectory -Force | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
try { Start-Transcript -Path (Join-Path $ServicesDirectory "install-$stamp.log") | Out-Null } catch { }
$os = (Get-CimInstance Win32_OperatingSystem).Caption
Ok $os

$Node = "C:\Program Files\nodejs\node.exe"
if (-not (Test-Path $Node)) {
	$found = Get-Command node.exe -ErrorAction SilentlyContinue
	if ($found) { $Node = $found.Source } else { Stop-Install "Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org." }
}
$nodeVersion = (& $Node -v).Trim()
if ([int]($nodeVersion.TrimStart("v").Split(".")[0]) -lt 22) { Stop-Install "Node.js $nodeVersion is too old. Install Node.js 22 LTS." }
$Npm = Join-Path (Split-Path $Node) "npm.cmd"
$Npx = Join-Path (Split-Path $Node) "npx.cmd"
Ok "Node.js $nodeVersion"

$pgBin = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
	Where-Object { $_.Directory.Parent.Name -match "^\d+$" } |
	Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (-not $pgBin) { Stop-Install "PostgreSQL is not installed. Install PostgreSQL 17 (EDB installer)." }
$pgMajor = [int]$pgBin.Directory.Parent.Name
if ($pgMajor -lt 17) { Stop-Install "PostgreSQL $pgMajor is too old. Install PostgreSQL 17." }
$Psql = $pgBin.FullName
$PgDir = $pgBin.Directory.FullName
$pgService = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
if (-not $pgService) { Stop-Install "PostgreSQL's Windows service was not found. Reinstall PostgreSQL 17 with the EDB installer." }
Ok "PostgreSQL $pgMajor (service $($pgService.Name))"

$Clamscan = Join-Path $ClamAvDirectory "clamscan.exe"
$Freshclam = Join-Path $ClamAvDirectory "freshclam.exe"
if (-not (Test-Path $Clamscan) -or -not (Test-Path $Freshclam)) { Stop-Install "ClamAV is not installed in $ClamAvDirectory. Install the Windows x64 .msi from https://www.clamav.net/downloads." }
Ok "ClamAV ($ClamAvDirectory)"

$Caddy = Join-Path $ToolsDirectory "caddy.exe"
if (-not (Test-Path $Caddy)) { Stop-Install "caddy.exe is missing. Download Caddy for Windows amd64 from https://caddyserver.com/download and put caddy.exe in $ToolsDirectory." }
$winsw = Get-ChildItem $ToolsDirectory -Filter "WinSW*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $winsw) { Stop-Install "WinSW is missing. Download WinSW-x64.exe (version 2.x) from https://github.com/winsw/winsw/releases and put it in $ToolsDirectory." }
Ok "Caddy and WinSW in $ToolsDirectory"

# The app is stopped for the rest of the install (also how an update starts).
$existingApp = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existingApp -and $existingApp.Status -ne "Stopped") {
	Stop-Service -Name $ServiceName -Force
	Ok "Stopped the running $ServiceName service"
}
$port3000 = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($port3000) {
	$owner = (Get-Process -Id ($port3000 | Select-Object -First 1).OwningProcess -ErrorAction SilentlyContinue).ProcessName
	Stop-Install "Something else is already using port 3000 ($owner). Close it (a start.bat window, npm run dev) and run install.ps1 again."
}

# ===========================================================================
Step "Settings"
$previous = $null
if (Test-Path $SettingsFile) { $previous = Get-Content $SettingsFile -Raw | ConvertFrom-Json }
if (-not $ServerName) { $ServerName = Ask "Name people type in the browser" $(if ($previous) { $previous.ServerName } else { "twd-docs" }) }
if ($ServerName -notmatch "^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$") { Stop-Install "'$ServerName' is not a usable name. Use lowercase letters, digits and hyphens, e.g. twd-docs." }

$lan = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq "Up" } | Select-Object -First 1
$detected = $null
$prefix = 24
if ($lan) { $detected = ($lan.IPv4Address | Select-Object -First 1) }
if (-not $ServerAddress) {
	$suggest = if ($previous) { $previous.ServerAddress } elseif ($detected) { $detected.IPAddress } else { "" }
	$ServerAddress = Ask "This PC's reserved LAN address" $suggest
}
$own = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -eq $ServerAddress } | Select-Object -First 1
if (-not $own) { Stop-Install "$ServerAddress is not an address of this PC. Check it with ipconfig." }
$prefix = [int]$own.PrefixLength
if ($own.PrefixOrigin -eq "Dhcp") {
	Note "$ServerAddress came from DHCP. Reserve it for this PC on the router, or the bookmark stops working when it changes."
}
if (-not $OfficeNetwork) { $OfficeNetwork = Ask "Office network allowed to connect" (Get-NetworkCidr $ServerAddress $prefix) }

if (-not $DataRoot) {
	$defaultData = "C:\TWD-Repository"
	$d = Get-Volume -DriveLetter D -ErrorAction SilentlyContinue
	if ($d -and $d.DriveType -eq "Fixed" -and $d.FileSystem -eq "NTFS") { $defaultData = "D:\TWD-Repository" }
	if ($previous) { $defaultData = $previous.DataRoot }
	$DataRoot = Ask "Private data folder (documents, signatures, logs)" $defaultData
}
$DataRoot = $DataRoot.TrimEnd("\")
if ($DataRoot -match "\s") { Stop-Install "The data folder must not contain spaces." }
if ($DataRoot -like "$AppDirectory*") { Stop-Install "The data folder must be outside the application folder." }
$dataVolume = Get-Volume -DriveLetter $DataRoot.Substring(0, 1) -ErrorAction SilentlyContinue
if (-not $dataVolume -or $dataVolume.FileSystem -ne "NTFS") { Stop-Install "$DataRoot must be on an NTFS drive (uploads need hard links; exFAT/FAT32 cannot do them)." }
if ($DataRoot.Substring(0, 1) -eq $env:SystemDrive.Substring(0, 1)) { Note "The data folder is on the system drive. A second internal disk is better if this PC has one." }

if (-not $BackupRoot) { $BackupRoot = Ask "Folder on the external backup drive" $(if ($previous) { $previous.BackupRoot } else { "E:\TWD-Backups" }) }
$BackupRoot = $BackupRoot.TrimEnd("\")
$backupVolume = Get-Volume -DriveLetter $BackupRoot.Substring(0, 1) -ErrorAction SilentlyContinue
if (-not $backupVolume) { Note "Backup drive $($BackupRoot.Substring(0, 2)) is not connected. Backups fail until it is." }
elseif ($backupVolume.FileSystem -ne "NTFS") { Note "Backup drive $($BackupRoot.Substring(0, 2)) is $($backupVolume.FileSystem), not NTFS. Format it NTFS (with BitLocker To Go)." }

Write-Host ""
Write-Host "   Address people use:  https://$ServerName   ($ServerAddress)"
Write-Host "   Office network:      $OfficeNetwork"
Write-Host "   Data folder:         $DataRoot"
Write-Host "   Backups:             $BackupRoot"
Write-Host "   Application:         $AppDirectory"
if (-not (Confirm "Continue with these settings?")) { Stop-Install "Cancelled. Nothing after this point was changed." }

# ===========================================================================
Step "Power settings"
& powercfg.exe /change standby-timeout-ac 0
& powercfg.exe /change hibernate-timeout-ac 0
Ok "Sleep and hibernate off on mains power"
Note "In the BIOS, turn on 'restore on AC power loss' so the PC comes back after a power cut (a script cannot do this)."

# ===========================================================================
Step "Data folders"
$Uploads = Join-Path $DataRoot "Uploads"
$Scanner = Join-Path $DataRoot "Scanner"
$ScanDb = Join-Path $Scanner "database"
$Logs = Join-Path $DataRoot "Logs"
New-Item -ItemType Directory -Path $Uploads, $ScanDb, $Logs -Force | Out-Null
Set-Acl-Private $DataRoot @()
Ok "$DataRoot is private to SYSTEM and Administrators (the app service is added in step 8)"
try {
	$bl = Get-BitLockerVolume -MountPoint $DataRoot.Substring(0, 2) -ErrorAction Stop
	if ($bl.ProtectionStatus -ne "On") { Note "BitLocker is off on $($DataRoot.Substring(0, 2)). Turn it on so a stolen disk does not expose the documents." }
} catch { Note "BitLocker status could not be read (Windows Home has no BitLocker)." }

# ===========================================================================
Step "Virus signatures (a few minutes the first time)"
$freshConf = Join-Path $Scanner "freshclam.conf"
$freshLines = @("DatabaseDirectory $ScanDb", "DatabaseMirror database.clamav.net")
if (Test-Path $freshConf) {
	# Keep anything added by hand (NotifyClamd, a proxy) and only make sure the two required lines are there.
	$current = Get-Content $freshConf
	$freshLines = @($freshLines) + @($current | Where-Object { $_ -notmatch "^\s*(DatabaseDirectory|DatabaseMirror)\s" })
}
Set-Content -Path $freshConf -Encoding ASCII -Value $freshLines
& $Freshclam "--config-file=$freshConf"
if (-not (Get-ChildItem $ScanDb -Include "main.cvd", "main.cld" -Recurse -ErrorAction SilentlyContinue)) {
	Stop-Install "freshclam did not download the signatures. Check the internet connection and run install.ps1 again."
}
Ok "Signatures in $ScanDb"

# ===========================================================================
Step "Database"
if ($pgService.StartType -ne "Automatic") { Set-Service -Name $pgService.Name -StartupType Automatic }
if ($pgService.Status -ne "Running") { Start-Service -Name $pgService.Name }
& sc.exe failure $pgService.Name reset= 3600 actions= restart/10000/restart/60000/restart/60000 | Out-Null
Write-Host "   Type the password chosen for the 'postgres' user when PostgreSQL was installed."
$secure = Read-Host "   postgres password" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

function Invoke-Sql([string] $Sql, [string] $Database = "postgres") {
	$out = & $Psql -X -q -U postgres -h 127.0.0.1 -p 5432 -d $Database -v ON_ERROR_STOP=1 -tAc $Sql
	if ($LASTEXITCODE -ne 0) { Stop-Install "PostgreSQL refused a request (message above)." }
	return ("$out").Trim()
}
$null = & $Psql -X -q -U postgres -h 127.0.0.1 -p 5432 -d postgres -tAc "select 1"
if ($LASTEXITCODE -ne 0) { Stop-Install "Could not sign in to PostgreSQL as 'postgres'. Check the password and that the $($pgService.Name) service is running." }
Ok "Signed in as postgres"

$restartPg = $false
if ((Invoke-Sql "show listen_addresses") -ne "localhost") {
	$null = Invoke-Sql "ALTER SYSTEM SET listen_addresses = 'localhost'"
	$restartPg = $true
}
$hbaFile = Invoke-Sql "show hba_file"
$dataDirectory = Invoke-Sql "show data_directory"
try {
	$hba = [IO.File]::ReadAllLines($hbaFile)
	$kept = New-Object System.Collections.Generic.List[string]
	$changed = $false
	$localKept = $false
	foreach ($line in $hba) {
		$tokens = $line.Trim() -split "\s+"
		if ($tokens.Count -ge 5 -and $tokens[0] -match "^host") {
			if ($tokens[3] -in @("127.0.0.1/32", "::1/128")) {
				$kept.Add($line)
				if ($tokens[3] -eq "127.0.0.1/32") { $localKept = $true }
				if ($tokens[4] -eq "trust") { Note "pg_hba.conf lets local connections in without a password ('trust'). Change it to scram-sha-256." }
			} else {
				$kept.Add("# disabled by TWD install.ps1 (local connections only): $line")
				$changed = $true
			}
		} else { $kept.Add($line) }
	}
	if ($changed -and $localKept) {
		Copy-Item -LiteralPath $hbaFile -Destination "$hbaFile.before-twd-install" -Force
		[IO.File]::WriteAllLines($hbaFile, $kept, (New-Object Text.UTF8Encoding $false))
		$restartPg = $true
		Ok "pg_hba.conf: only 127.0.0.1 and ::1 may connect (old file kept as pg_hba.conf.before-twd-install)"
	} elseif ($changed) {
		Note "pg_hba.conf has no 127.0.0.1/32 line, so it was left unchanged. Edit it by hand (deploy/README.md section 4)."
	} else { Ok "pg_hba.conf already allows local connections only" }
} catch { Note "Could not edit $hbaFile ($($_.Exception.Message)). Restrict it by hand (deploy/README.md section 4)." }
if ($restartPg) {
	Restart-Service -Name $pgService.Name -Force
	# Native stderr redirected under "Stop" would end the script; the exit code decides here.
	$ErrorActionPreference = "Continue"
	for ($i = 0; $i -lt 30; $i++) {
		$null = & $Psql -X -q -U postgres -h 127.0.0.1 -p 5432 -d postgres -tAc "select 1" 2>$null
		if ($LASTEXITCODE -eq 0) { break }
		Start-Sleep -Seconds 1
	}
	$ErrorActionPreference = "Stop"
	Ok "PostgreSQL restarted, listening on this PC only"
}
if ($dataDirectory -like "$env:SystemDrive*" -and $DataRoot.Substring(0, 1) -ne $env:SystemDrive.Substring(0, 1)) {
	Note "PostgreSQL keeps its data in $dataDirectory, on the system drive. Fine to leave; it is backed up nightly either way."
}

$envFile = Join-Path $AppDirectory ".env.local"
$oldEnv = Read-EnvFile $envFile
$dbPassword = $null
if ($oldEnv["DATABASE_URL"] -match "^postgresql://twd:([0-9a-f]{32,})@127\.0\.0\.1:5432/twd$") { $dbPassword = $Matches[1] }
if (-not $dbPassword) {
	$bytes = New-Object byte[] 24
	[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
	$dbPassword = -join ($bytes | ForEach-Object { $_.ToString("x2") })
}
if ((Invoke-Sql "select count(*) from pg_roles where rolname = 'twd'") -eq "0") {
	$null = Invoke-Sql "CREATE ROLE twd LOGIN NOSUPERUSER NOCREATEROLE PASSWORD '$dbPassword'"
	Ok "Created the database role twd"
} else {
	$null = Invoke-Sql "ALTER ROLE twd LOGIN NOSUPERUSER NOCREATEROLE PASSWORD '$dbPassword'"
	Ok "Database role twd exists (password set to the one in .env.local)"
}
if ((Invoke-Sql "select count(*) from pg_database where datname = 'twd'") -eq "0") {
	$null = Invoke-Sql "CREATE DATABASE twd OWNER twd ENCODING 'UTF8' TEMPLATE template0"
	Ok "Created the empty database twd"
}
$tableCount = [int](Invoke-Sql "select count(*) from information_schema.tables where table_schema = 'public'" "twd")
$DatabaseReady = $tableCount -gt 0
if ($DatabaseReady) {
	$userCount = Invoke-Sql "select count(*) from users" "twd"
	if (-not $previous) {
		Write-Host "   The database twd already holds data ($userCount accounts)." -ForegroundColor Yellow
		if (-not (Confirm "Is this the real TWD data, moved here as in deploy/README.md section 10?")) {
			Stop-Install "Remove the database twd (for example a leftover test copy) or finish section 10, then run install.ps1 again."
		}
	}
	Ok "Database twd holds data ($userCount accounts)"
	if ($BackupActorId) {
		if ($BackupActorId -notmatch "^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$") { Stop-Install "-BackupActorId must be a user id like 1b2c3d4e-.... List accounts with: npm run accounts -- list" }
		$isAdmin = Invoke-Sql "select count(*) from users where id = '$BackupActorId' and role = 'ADMIN' and status = 'ACTIVE'" "twd"
		if ($isAdmin -ne "1") { Stop-Install "$BackupActorId is not an active TWD Admin. List accounts with: npm run accounts -- list" }
	}
} else {
	Ok "Database twd is empty, waiting for the data move (deploy/README.md section 10)"
	if ($BackupActorId) { Note "The backup task needs an Admin who exists in the database. Run install.ps1 again with -BackupActorId after the data move." ; $BackupActorId = $null }
}
Remove-Item Env:\PGPASSWORD

# ===========================================================================
Step "Application (installing and building takes several minutes)"
$databaseUrl = "postgresql://twd:$dbPassword@127.0.0.1:5432/twd"
$managed = [ordered]@{
	NEXT_PUBLIC_SITE_URL      = "https://$ServerName"
	DATABASE_URL              = $databaseUrl
	DIRECT_URL                = $databaseUrl
	DOCUMENT_STORAGE_ROOT     = (Quote $Uploads)
	DOCUMENT_BACKUP_ROOT      = (Quote $BackupRoot)
	DOCUMENT_MIN_FREE_MIB     = "10240"
	PG_DUMP_EXECUTABLE        = (Quote (Join-Path $PgDir "pg_dump.exe"))
	PG_RESTORE_EXECUTABLE     = (Quote (Join-Path $PgDir "pg_restore.exe"))
	DOCUMENT_PYTHON           = ""
	DOCUMENT_PDFTOTEXT        = ""
	DOCUMENT_PDFTOPPM         = ""
	DOCUMENT_TESSERACT        = ""
}
$keep = @("DOCUMENT_MIN_FREE_MIB")
if ($oldEnv["DOCUMENT_SCANNER_EXECUTABLE"] -like "*clamdscan*") {
	Ok "Keeping the ClamAV daemon (clamdscan) settings already in .env.local"
} else {
	$managed["DOCUMENT_SCANNER_EXECUTABLE"] = (Quote $Clamscan)
	$managed["DOCUMENT_SCANNER_DATABASE"] = (Quote $ScanDb)
	$managed["DOCUMENT_SCANNER_CONFIG"] = ""
}
$managedTable = @{}
foreach ($k in $managed.Keys) { $managedTable[$k] = $managed[$k] }
if (-not (Test-Path $envFile)) { New-Item -ItemType File -Path $envFile | Out-Null }
& icacls.exe $envFile /inheritance:r /grant:r "*S-1-5-18:F" "*S-1-5-32-544:F" | Out-Null
Write-EnvFile $envFile $managedTable $keep
Ok ".env.local written (passwords generated, never shown)"

Push-Location $AppDirectory
try {
	Invoke-Checked $Npm @("ci", "--no-audit", "--no-fund") "npm ci (installing the app's libraries)"
	Invoke-Checked $Npm @("run", "build") "npm run build"
	Ok "Built for https://$ServerName"
	if ($DatabaseReady) {
		Invoke-Checked $Npx @("prisma", "migrate", "deploy") "Applying database migrations"
		Ok "Database migrations up to date"
	}
} finally { Pop-Location }

# The code is readable by everyone but changeable only by administrators: the
# service runs whatever is in this folder, so a signed-in user must not edit it.
Set-Acl-Private $Base @("*S-1-5-32-545:(OI)(CI)RX")
& icacls.exe $envFile /inheritance:r /grant:r "*S-1-5-18:F" "*S-1-5-32-544:F" | Out-Null
Ok "${Base}: Users may read, only administrators may change; .env.local private"

# ===========================================================================
Step "Services"
$serviceExe = Join-Path $ServicesDirectory "$ServiceName.exe"
if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
	if (Test-Path $serviceExe) { & $serviceExe uninstall | Out-Null } else { & sc.exe delete $ServiceName | Out-Null }
	Wait-ServiceGone $ServiceName
}
Copy-Item -LiteralPath $winsw.FullName -Destination $serviceExe -Force
$xml = @"
<!-- Generated by deploy/windows/install.ps1 from deploy/windows/twd-app.xml. Run install.ps1 again to change it. -->
<service>
  <id>$ServiceName</id>
  <name>TWD Project Monitoring</name>
  <description>TWD document system. Listens on 127.0.0.1:3000 behind Caddy (https://$ServerName).</description>
  <executable>$Node</executable>
  <arguments>node_modules\next\dist\bin\next start --hostname 127.0.0.1 --port 3000</arguments>
  <workingdirectory>$AppDirectory</workingdirectory>
  <env name="NODE_ENV" value="production" />
  <startmode>Automatic</startmode>
  <depend>$($pgService.Name)</depend>
  <onfailure action="restart" delay="10 sec" />
  <onfailure action="restart" delay="60 sec" />
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>20 sec</stoptimeout>
  <logpath>$Logs</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
</service>
"@
Set-Content -Path (Join-Path $ServicesDirectory "$ServiceName.xml") -Encoding ASCII -Value $xml
Invoke-Checked $serviceExe @("install") "Installing the $ServiceName service"
# A virtual service account: no password to keep, and it can reach only what is granted below.
Invoke-Checked "sc.exe" @("config", $ServiceName, "obj=", $ServiceAccount) "Setting the service account"
& icacls.exe $Base /grant "${ServiceAccount}:(OI)(CI)RX" | Out-Null
& icacls.exe (Join-Path $AppDirectory ".next") /grant "${ServiceAccount}:(OI)(CI)M" | Out-Null
& icacls.exe $envFile /grant "${ServiceAccount}:R" | Out-Null
& icacls.exe $DataRoot /grant "${ServiceAccount}:(OI)(CI)M" | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Install "Could not give $ServiceAccount access to $DataRoot." }
Ok "$ServiceName service installed (starts with Windows, after $($pgService.Name), runs as $ServiceAccount)"

$caddyfile = Join-Path $ServicesDirectory "Caddyfile"
$caddyLog = (Join-Path $Logs "caddy.log").Replace("\", "/")
$caddyConfig = @"
# Generated by deploy/windows/install.ps1 from deploy/Caddyfile. Run install.ps1 again to change it.
# LAN-only HTTPS. The application listens on 127.0.0.1:3000 only, so this is the one way in.
{
	admin localhost:2019
	# Caddy's own messages (start-up, certificates), not an access log.
	log {
		output file $caddyLog {
			roll_size 10MiB
			roll_keep 5
		}
	}
}

$ServerName, $ServerAddress {
	bind $ServerAddress
	tls internal
	request_body {
		max_size 25MB
	}
	# No site-level log directive on purpose: setup and reset links carry a
	# one-time code in the query string, which an access log would record.
	reverse_proxy 127.0.0.1:3000
}
"@
Set-Content -Path $caddyfile -Encoding ASCII -Value $caddyConfig
& $Caddy validate --config $caddyfile --adapter caddyfile
if ($LASTEXITCODE -ne 0) { Stop-Install "Caddy rejected the generated Caddyfile (message above)." }
if (Get-Service -Name "caddy" -ErrorAction SilentlyContinue) {
	Stop-Service -Name "caddy" -Force -ErrorAction SilentlyContinue
	& sc.exe delete caddy | Out-Null
	Wait-ServiceGone "caddy"
}
foreach ($port in 80, 443) {
	$busy = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
		Where-Object { $_.LocalAddress -in @("0.0.0.0", "::", $ServerAddress) } | Select-Object -First 1
	if ($busy) {
		$owner = (Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue).ProcessName
		Stop-Install "Port $port is already used by $owner. Stop that program (IIS, another web server) and run install.ps1 again."
	}
}
New-Service -Name "caddy" -DisplayName "TWD HTTPS (Caddy)" -StartupType Automatic `
	-BinaryPathName "`"$Caddy`" run --config `"$caddyfile`" --adapter caddyfile" | Out-Null
& sc.exe failure caddy reset= 3600 actions= restart/10000/restart/60000/restart/60000 | Out-Null
Start-Service -Name "caddy"
Ok "caddy service installed and started (https://$ServerName on $ServerAddress)"

$rootCert = Join-Path $env:SystemRoot "System32\config\systemprofile\AppData\Roaming\Caddy\pki\authorities\local\root.crt"
for ($i = 0; $i -lt 60 -and -not (Test-Path $rootCert); $i++) { Start-Sleep -Seconds 1 }
if (-not (Test-Path $rootCert)) { Stop-Install "Caddy did not create its certificate. Read $($caddyLog.Replace('/', '\'))." }

if ($DatabaseReady) {
	Start-Service -Name $ServiceName
	Ok "$ServiceName started"
} else {
	Note "$ServiceName is installed but not started: the database is empty. Do deploy/README.md section 10, then start it in services.msc (or run install.ps1 again)."
}

# ===========================================================================
Step "Network, name and certificate"
Remove-NetFirewallRule -DisplayName "TWD HTTPS (office LAN)" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "TWD block direct app and database ports" -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName "TWD HTTPS (office LAN)" -Direction Inbound -Protocol TCP -LocalPort 80, 443 `
	-RemoteAddress $OfficeNetwork -Profile Private, Domain -Action Allow | Out-Null
New-NetFirewallRule -DisplayName "TWD block direct app and database ports" -Direction Inbound -Protocol TCP `
	-LocalPort 3000, 5432 -Action Block | Out-Null
Ok "Firewall: 80/443 open to $OfficeNetwork only; 3000 and 5432 blocked"
$netProfile = Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.InterfaceIndex -eq $own.InterfaceIndex } | Select-Object -First 1
if ($netProfile -and $netProfile.NetworkCategory -eq "Public") {
	Write-Host "   Windows treats this network ('$($netProfile.Name)') as Public, so other PCs cannot connect." -ForegroundColor Yellow
	if (Confirm "Mark it as a Private (office) network?") {
		Set-NetConnectionProfile -InterfaceIndex $own.InterfaceIndex -NetworkCategory Private
		Ok "Network '$($netProfile.Name)' is now Private"
	} else { Problem "The network is Public: the GM's PC cannot connect until it is marked Private." }
}

New-Item -ItemType Directory -Path $ClientDirectory -Force | Out-Null
Copy-Item -LiteralPath $rootCert -Destination (Join-Path $ClientDirectory "twd-root.crt") -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "client-setup.ps1") -Destination $ClientDirectory -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "client-setup.bat") -Destination $ClientDirectory -Force
@{ ServerName = $ServerName; ServerAddress = $ServerAddress } | ConvertTo-Json |
	Set-Content -Path (Join-Path $ClientDirectory "client-settings.json") -Encoding ASCII
# This PC is a client too: same certificate, name and shortcut as every other PC.
& (Join-Path $ClientDirectory "client-setup.ps1") -NoPause
Ok "Folder for the GM's PC: $ClientDirectory"

# ===========================================================================
Step "Scheduled tasks"
$taskArgs = @{
	AppDirectory    = $AppDirectory
	Node            = $Node
	Freshclam       = $Freshclam
	FreshclamConfig = $freshConf
	LogDirectory    = $Logs
}
if ($BackupActorId) { $taskArgs["ActorId"] = $BackupActorId }
& (Join-Path $PSScriptRoot "register-tasks.ps1") @taskArgs
if (-not $BackupActorId) {
	$hasBackup = Get-ScheduledTask -TaskName "TWD nightly backup" -ErrorAction SilentlyContinue
	if ($hasBackup) { Ok "Nightly backup task kept as registered earlier" }
	else { Note "No nightly backup yet. After the data move, run install.ps1 again with -BackupActorId <id of an active Admin>." }
}

# ===========================================================================
Step "Checking storage and the virus scanner"
Write-Host "   (Windows Security may report a test virus. That is the harmless EICAR test text the check uses.)"
Push-Location $AppDirectory
& $Node scripts\storage-check.mjs --init
$storageOk = ($LASTEXITCODE -eq 0)
Pop-Location
if ($storageOk) { Ok "Storage, hard links and scanner work" } else { Problem "The storage/scanner check failed (message above). Uploads will be refused until it passes." }

@{
	ServerName    = $ServerName
	ServerAddress = $ServerAddress
	OfficeNetwork = $OfficeNetwork
	DataRoot      = $DataRoot
	BackupRoot    = $BackupRoot
	AppDirectory  = $AppDirectory
	Base          = $Base
	PgService     = $pgService.Name
	Node          = $Node
	InstalledAt   = (Get-Date -Format "yyyy-MM-ddTHH:mm:sszzz")
} | ConvertTo-Json | Set-Content -Path $SettingsFile -Encoding ASCII

# ===========================================================================
Write-Host ""
if ($Problems.Count) {
	Write-Host "Install finished with problems:" -ForegroundColor Red
	$Problems | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
} else {
	Write-Host "Install finished." -ForegroundColor Green
}
if ($Notes.Count) {
	Write-Host "Worth reading:" -ForegroundColor Yellow
	$Notes | ForEach-Object { Write-Host "  - $_" }
}
Write-Host ""
Write-Host "Next:"
$n = 1
if (-not $DatabaseReady) { Write-Host "  $n. Move the data from Supabase: deploy/README.md section 10. Then run install.ps1 again with -BackupActorId <Admin id>."; $n++ }
Write-Host "  $n. Run deploy\windows\verify.ps1, restart this PC, and run verify.ps1 again."; $n++
Write-Host "  $n. Copy $ClientDirectory to a USB stick, and on the GM's PC double-click client-setup.bat."; $n++
Write-Host "  $n. On each PC open https://$ServerName and save it as a bookmark."
try { Stop-Transcript | Out-Null } catch { }
if ($Problems.Count) { exit 1 }
exit 0
