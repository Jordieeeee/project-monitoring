<#
.SYNOPSIS
  Checks that the TWD server PC is set up and running. Changes nothing except a
  throw-away test folder inside the uploads folder (storage check).

.DESCRIPTION
  Run it from PowerShell opened with "Run as administrator":
    - right after install.ps1,
    - again after restarting the PC (proves everything starts with nobody signed in:
      restart, wait at the sign-in screen for 2 minutes, then sign in and run it),
    - whenever something seems wrong.
  Each line says PASS, WARN or FAIL. Exit code 1 means at least one FAIL.
  Reads the settings install.ps1 saved in <base>\services\install-settings.json.

.PARAMETER SkipScanner
  Skip the storage and virus-scanner test (it takes about 30 seconds).
#>
param([switch] $SkipScanner)

$ErrorActionPreference = "Continue"
$AppDirectory = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Base = Split-Path -Parent $AppDirectory
$SettingsFile = Join-Path $Base "services\install-settings.json"
$script:Failures = 0
$script:Warnings = 0

function Pass([string] $Text) { Write-Host "  PASS  $Text" -ForegroundColor Green }
function Warn([string] $Text) { Write-Host "  WARN  $Text" -ForegroundColor Yellow; $script:Warnings++ }
function Fail([string] $Text) { Write-Host "  FAIL  $Text" -ForegroundColor Red; $script:Failures++ }
function Section([string] $Text) { Write-Host ""; Write-Host $Text -ForegroundColor Cyan }

$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
	Write-Host "Run this from PowerShell opened with 'Run as administrator'." -ForegroundColor Red
	exit 1
}
if (-not (Test-Path $SettingsFile)) {
	Write-Host "$SettingsFile not found. Run install.ps1 first." -ForegroundColor Red
	exit 1
}
$s = Get-Content $SettingsFile -Raw | ConvertFrom-Json
$boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
Write-Host "TWD server check - $(Get-Date -Format 'yyyy-MM-dd HH:mm')" -ForegroundColor Cyan
Write-Host ("This PC started {0:yyyy-MM-dd HH:mm} ({1:N0} minutes ago)." -f $boot, ((Get-Date) - $boot).TotalMinutes)

# ---------------------------------------------------------------------------
Section "Database"
$envValues = @{}
$envFile = Join-Path $AppDirectory ".env.local"
if (Test-Path $envFile) {
	foreach ($line in [IO.File]::ReadAllLines($envFile)) {
		if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') { $envValues[$Matches[1]] = $Matches[2].Trim().Trim('"') }
	}
}
$psql = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
	Where-Object { $_.Directory.Parent.Name -match "^\d+$" } |
	Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
$databaseReady = $false
if ($envValues["DATABASE_URL"] -match "^postgresql://twd:([^@]+)@127\.0\.0\.1:5432/twd$" -and $psql) {
	$env:PGPASSWORD = $Matches[1]
	function Sql([string] $Query) { return ("" + (& $psql.FullName -X -q -U twd -h 127.0.0.1 -p 5432 -d twd -tAc $Query 2>$null)).Trim() }
	if ((Sql "select 1") -eq "1") {
		Pass "The app's database account can sign in to the twd database"
		if ((Sql "select rolsuper from pg_roles where rolname = current_user") -eq "f") { Pass "twd is not a superuser" }
		else { Fail "The twd database account is a superuser. It must not be." }
		$tables = [int](Sql "select count(*) from information_schema.tables where table_schema = 'public'")
		if ($tables -gt 0) {
			$databaseReady = $true
			Pass ("The database holds data ({0} accounts)" -f (Sql "select count(*) from users"))
		} else {
			Warn "The database is empty: the data move (deploy/README.md section 10) has not been done yet."
		}
	} else {
		Fail "Cannot sign in to the twd database with the password in .env.local. Run install.ps1 again."
	}
	Remove-Item Env:\PGPASSWORD
} else {
	Fail "DATABASE_URL in .env.local is missing or not the local database. Run install.ps1 again."
}

# ---------------------------------------------------------------------------
Section "Services (must start with Windows, with nobody signed in)"
foreach ($name in @($s.PgService, "twd-app", "caddy")) {
	$svc = Get-Service -Name $name -ErrorAction SilentlyContinue
	if (-not $svc) { Fail "Service $name is not installed. Run install.ps1 again."; continue }
	if ($svc.StartType -ne "Automatic") { Fail "Service $name starts '$($svc.StartType)', not Automatic." }
	if ($svc.Status -eq "Running") { Pass "Service $name is running and starts automatically" }
	elseif ($name -eq "twd-app" -and -not $databaseReady) { Warn "Service twd-app is stopped (expected until the data move is done)." }
	else { Fail "Service $name is $($svc.Status). Start it in services.msc; if it stops again, read $($s.DataRoot)\Logs." }
}
$appService = Get-CimInstance Win32_Service -Filter "Name='twd-app'" -ErrorAction SilentlyContinue
if ($appService) {
	if ($appService.StartName -eq "NT SERVICE\twd-app") { Pass "twd-app runs as its own service account, not a person's" }
	else { Fail "twd-app runs as '$($appService.StartName)'. Run install.ps1 again." }
	$deps = (Get-Service twd-app).ServicesDependedOn | ForEach-Object { $_.Name }
	if ($deps -contains $s.PgService) { Pass "twd-app waits for PostgreSQL at start-up" }
	else { Warn "twd-app does not wait for PostgreSQL. Run install.ps1 again." }
}

# ---------------------------------------------------------------------------
Section "Reachability"
function Listeners([int] $Port) { return @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.LocalAddress } | Sort-Object -Unique) }
$local = @("127.0.0.1", "::1")
foreach ($check in @(@{ Port = 3000; What = "The application" }, @{ Port = 5432; What = "PostgreSQL" })) {
	$addresses = Listeners $check.Port
	if (-not $addresses.Count) {
		if ($check.Port -eq 3000 -and -not $databaseReady) { continue }
		Fail "$($check.What) is not listening on port $($check.Port)."
	} elseif (@($addresses | Where-Object { $local -notcontains $_ }).Count) {
		Fail "$($check.What) listens on $($addresses -join ', '): other PCs could bypass HTTPS. It must be 127.0.0.1 only."
	} else { Pass "$($check.What) is reachable from this PC only (port $($check.Port))" }
}
if ((Listeners 443) -contains $s.ServerAddress) { Pass "HTTPS is listening on $($s.ServerAddress):443" }
else { Fail "Nothing listens on $($s.ServerAddress):443. Check the caddy service and $($s.DataRoot)\Logs\caddy.log." }

$own = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -eq $s.ServerAddress }
if ($own) { Pass "This PC still has the address $($s.ServerAddress)" }
else { Fail "This PC no longer has $($s.ServerAddress) (ipconfig shows its address). Reserve the address on the router, or run install.ps1 again and then client-setup on every PC." }
try {
	$resolved = [Net.Dns]::GetHostAddresses($s.ServerName) | ForEach-Object { $_.IPAddressToString }
	if ($resolved -contains $s.ServerAddress) { Pass "$($s.ServerName) points to $($s.ServerAddress)" }
	else { Fail "$($s.ServerName) points to $($resolved -join ', '), not $($s.ServerAddress)." }
} catch { Fail "$($s.ServerName) cannot be found. Run $Base\client-setup\client-setup.bat on this PC." }

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
if ($databaseReady) {
	try {
		$r = Invoke-WebRequest -Uri "http://127.0.0.1:3000/login" -UseBasicParsing -TimeoutSec 20
		if ($r.StatusCode -eq 200) { Pass "The application answers on this PC" } else { Fail "The application answered HTTP $($r.StatusCode)." }
	} catch { Fail "The application does not answer on 127.0.0.1:3000 ($($_.Exception.Message)). Read $($s.DataRoot)\Logs\twd-app.*.log." }
}
try {
	$r = Invoke-WebRequest -Uri "https://$($s.ServerName)/login" -UseBasicParsing -TimeoutSec 20
	if ($r.StatusCode -eq 200) { Pass "https://$($s.ServerName) opens with a trusted certificate (the bookmark works)" }
} catch {
	$response = $_.Exception.Response
	if ($response -and [int]$response.StatusCode -eq 502 -and -not $databaseReady) { Warn "https://$($s.ServerName) answers with a trusted certificate; the app behind it is not running yet." }
	elseif ($response) { Fail "https://$($s.ServerName) answered HTTP $([int]$response.StatusCode)." }
	else { Fail "https://$($s.ServerName) failed ($($_.Exception.Message)). A certificate error means client-setup.bat has not been run on this PC." }
}

$rules = @("TWD HTTPS (office LAN)", "TWD block direct app and database ports")
foreach ($rule in $rules) {
	$found = Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
	if ($found -and $found.Enabled -eq "True") { Pass "Firewall rule '$rule'" } else { Fail "Firewall rule '$rule' is missing or disabled. Run install.ps1 again." }
}
$netProfile = Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $own -and $_.InterfaceIndex -eq $own.InterfaceIndex } | Select-Object -First 1
if ($netProfile -and $netProfile.NetworkCategory -eq "Public") { Fail "Windows treats the office network as Public, so other PCs cannot connect. Run install.ps1 again." }
elseif ($netProfile) { Pass "The office network is $($netProfile.NetworkCategory)" }

# ---------------------------------------------------------------------------
Section "Files, scanner and backups"
function Broad-Access([string] $Path) {
	$broad = @("S-1-1-0", "S-1-5-7", "S-1-5-4", "S-1-5-11", "S-1-5-32-545", "S-1-5-32-546")
	$found = @()
	foreach ($rule in (Get-Acl -LiteralPath $Path).Access) {
		if ($rule.AccessControlType -ne "Allow") { continue }
		try { $sid = $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { continue }
		if ($broad -contains $sid) { $found += $rule }
	}
	return $found
}
if (@(Broad-Access $s.DataRoot).Count) { Fail "$($s.DataRoot) is open to ordinary users. Run install.ps1 again." }
else { Pass "$($s.DataRoot) is private" }
if ((Test-Path $envFile) -and @(Broad-Access $envFile).Count) { Fail ".env.local (it holds the database password) is open to ordinary users. Run install.ps1 again." }
elseif (Test-Path $envFile) { Pass ".env.local is private" }
$writable = @(Broad-Access $Base | Where-Object { $_.FileSystemRights -match "Write|Modify|FullControl" })
if ($writable.Count) { Fail "Ordinary users can change the program files in $Base. Run install.ps1 again." }
else { Pass "Only administrators can change the program files" }

$signatures = Get-ChildItem (Join-Path $s.DataRoot "Scanner\database") -Include "*.cvd", "*.cld" -Recurse -ErrorAction SilentlyContinue |
	Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $signatures) { Fail "No virus signatures. Run the 'TWD malware signature update' task (or install.ps1 again)." }
else {
	$age = ((Get-Date) - $signatures.LastWriteTime).TotalDays
	if ($age -ge 3) { Fail ("Virus signatures are {0:N1} days old: uploads are refused. Check the internet connection and the signature task." -f $age) }
	elseif ($age -ge 2) { Warn ("Virus signatures are {0:N1} days old (uploads stop at 3)." -f $age) }
	else { Pass ("Virus signatures updated {0:N1} days ago" -f $age) }
}

if (-not $SkipScanner) {
	Push-Location $AppDirectory
	$output = & $s.Node scripts\storage-check.mjs 2>&1
	$code = $LASTEXITCODE
	Pop-Location
	if ($code -eq 0) { Pass "Storage test: private folder, hard links, scanner accepts a clean file and rejects test viruses" }
	else { Fail "Storage test failed: $(($output | Select-Object -Last 3) -join ' ')" }
}

$dataDrive = Get-PSDrive -Name $s.DataRoot.Substring(0, 1) -ErrorAction SilentlyContinue
if ($dataDrive) {
	$freeGb = $dataDrive.Free / 1GB
	if ($freeGb -lt 10) { Fail ("Only {0:N1} GB free on {1}: uploads are refused below 10 GB." -f $freeGb, $s.DataRoot.Substring(0, 2)) }
	elseif ($freeGb -lt 50) { Warn ("{0:N1} GB free on {1}." -f $freeGb, $s.DataRoot.Substring(0, 2)) }
	else { Pass ("{0:N0} GB free on {1}" -f $freeGb, $s.DataRoot.Substring(0, 2)) }
}
$backupDrive = $s.BackupRoot.Substring(0, 2)
if (Test-Path "$backupDrive\") { Pass "Backup drive $backupDrive is connected" }
else { Fail "Backup drive $backupDrive is not connected: tonight's backup will fail." }

foreach ($task in @("TWD malware signature update", "TWD health check", "TWD nightly backup")) {
	$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
	if (-not $t) {
		if ($task -eq "TWD nightly backup") { Warn "No nightly backup task. After the data move, run install.ps1 again with -BackupActorId <Admin id>." }
		else { Fail "Scheduled task '$task' is missing. Run install.ps1 again." }
		continue
	}
	$info = Get-ScheduledTaskInfo -TaskName $task
	if ($info.LastTaskResult -eq 0) { Pass "Task '$task' (last run OK)" }
	elseif ($info.LastTaskResult -eq 267011) { Pass "Task '$task' (registered, not run yet)" }
	else { Warn ("Task '{0}' last result {1}: read the log in {2}\Logs." -f $task, $info.LastTaskResult, $s.DataRoot) }
}

# ---------------------------------------------------------------------------
Section "Power"
$sleep = (& powercfg.exe /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE) -join " "
$values = [regex]::Matches($sleep, "0x[0-9a-fA-F]{8}") | ForEach-Object { $_.Value }
if ($values.Count -ge 2 -and [Convert]::ToInt32($values[$values.Count - 2], 16) -eq 0) { Pass "The PC never sleeps on mains power" }
elseif ($values.Count -ge 2) { Fail "The PC goes to sleep on mains power: other PCs lose the system. Run install.ps1 again." }
else { Warn "Could not read the sleep setting." }
if (Test-Path "C:\TWD-Test") { Warn "The Windows test install (C:\TWD-Test) is still here. Remove it with its cleanup.bat." }

# ---------------------------------------------------------------------------
Write-Host ""
if ($script:Failures) {
	Write-Host "$($script:Failures) problem(s) to fix, $($script:Warnings) warning(s)." -ForegroundColor Red
	exit 1
}
Write-Host "All checks passed ($($script:Warnings) warning(s))." -ForegroundColor Green
Write-Host "Not checked here (do by hand, deploy/README.md section 9): signing in, uploads and"
Write-Host "previews from the GM's PC, refusing a 21 MB file and a renamed .exe, and a test restore."
exit 0
