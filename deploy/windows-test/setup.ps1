<#
  TWD system - TEST install on one Windows PC. Start it with setup.bat.

  Installs into C:\TWD-Test:
    app\           the application (from app.zip)
    Data\Uploads   uploaded files (copied from the Uploads folder beside this script)
    Data\Scanner   virus signatures for ClamAV
  and creates the PostgreSQL role and database "twd" from twd-test.dump.

  Needs, installed beforehand: Node.js 22 LTS, PostgreSQL 17, ClamAV.
  Undo everything with cleanup.bat.
  This is a test setup (http://localhost:3000, no HTTPS, no backups).
  The office server is installed with deploy/README.md instead.
#>
$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = "C:\TWD-Test"
$App = Join-Path $Root "app"
$Data = Join-Path $Root "Data"
$Uploads = Join-Path $Data "Uploads"
$Scanner = Join-Path $Data "Scanner"
$ScanDb = Join-Path $Scanner "database"

function Step([string]$Text) { Write-Host ""; Write-Host "== $Text" -ForegroundColor Cyan }
function Ok([string]$Text) { Write-Host "   OK  $Text" -ForegroundColor Green }
function Stop-Setup([string]$Text) {
	Write-Host ""
	Write-Host "SETUP STOPPED: $Text" -ForegroundColor Red
	exit 1
}

Write-Host "TWD system - test install" -ForegroundColor Cyan
Write-Host "Installs into $Root and creates a PostgreSQL database called twd."

# ---------------------------------------------------------------------------
Step "1/8 Checking this PC"
if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") {
	Stop-Setup "This package is built for 64-bit Intel/AMD Windows. This PC reports '$env:PROCESSOR_ARCHITECTURE'."
}
foreach ($file in "app.zip", "twd-test.dump") {
	if (-not (Test-Path (Join-Path $Here $file))) { Stop-Setup "$file is missing from $Here. Copy the whole package folder." }
}
if ($Here.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase)) {
	Stop-Setup "Run this from the package folder (Desktop or USB), not from inside $Root."
}
if (Test-Path $Root) {
	Stop-Setup "$Root already exists. To start over, run cleanup.bat first, then setup.bat again."
}
Ok "64-bit Windows, package complete"

# ---------------------------------------------------------------------------
Step "2/8 Checking Node.js, PostgreSQL and ClamAV"
$Node = "C:\Program Files\nodejs\node.exe"
if (-not (Test-Path $Node)) {
	$found = Get-Command node.exe -ErrorAction SilentlyContinue
	if ($found) { $Node = $found.Source } else { Stop-Setup "Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org, then run setup.bat again." }
}
$nodeVersion = (& $Node -v).Trim()
if ([int]($nodeVersion.TrimStart("v").Split(".")[0]) -lt 22) {
	Stop-Setup "Node.js $nodeVersion is too old. Install Node.js 22 LTS from https://nodejs.org."
}
Ok "Node.js $nodeVersion"

$pgBin = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
	Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (-not $pgBin) { Stop-Setup "PostgreSQL is not installed. Install PostgreSQL 17 (EDB installer from https://www.postgresql.org/download/windows/), then run setup.bat again." }
$pgMajor = [int]$pgBin.Directory.Parent.Name
if ($pgMajor -lt 17) { Stop-Setup "PostgreSQL $pgMajor is too old for the database copy. Install PostgreSQL 17." }
$Psql = $pgBin.FullName
$PgDir = $pgBin.Directory.FullName
$PgRestore = Join-Path $PgDir "pg_restore.exe"
Ok "PostgreSQL $pgMajor ($PgDir)"

$ClamDir = "C:\Program Files\ClamAV"
$Clamscan = Join-Path $ClamDir "clamscan.exe"
$Freshclam = Join-Path $ClamDir "freshclam.exe"
if (-not (Test-Path $Clamscan) -or -not (Test-Path $Freshclam)) {
	Stop-Setup "ClamAV is not installed in $ClamDir. Install the Windows x64 .msi from https://www.clamav.net/downloads, then run setup.bat again."
}
Ok "ClamAV ($ClamDir)"

# ---------------------------------------------------------------------------
Step "3/8 Connecting to PostgreSQL"
Write-Host "   Type the password you chose for the 'postgres' user when installing PostgreSQL."
$secure = Read-Host "   postgres password" -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))

function Invoke-Sql([string]$Sql) {
	$out = & $Psql -U postgres -h 127.0.0.1 -p 5432 -d postgres -v ON_ERROR_STOP=1 -tAc $Sql
	if ($LASTEXITCODE -ne 0) { Stop-Setup "PostgreSQL refused the request above." }
	return "$out".Trim()
}
$null = & $Psql -U postgres -h 127.0.0.1 -p 5432 -d postgres -tAc "select 1"
if ($LASTEXITCODE -ne 0) {
	Stop-Setup "Could not sign in to PostgreSQL as 'postgres'. Check the password, and that the postgresql service is running (services.msc)."
}
if ((Invoke-Sql "select count(*) from pg_database where datname = 'twd'") -ne "0") {
	Stop-Setup "A database called twd already exists. Run cleanup.bat first, or remove it in pgAdmin."
}
if ((Invoke-Sql "select count(*) from pg_roles where rolname = 'twd'") -ne "0") {
	Stop-Setup "A PostgreSQL user called twd already exists. Run cleanup.bat first, or remove it in pgAdmin."
}
Ok "signed in as postgres"

# ---------------------------------------------------------------------------
Step "4/8 Unpacking the app to $App (a few minutes)"
New-Item -ItemType Directory -Path $App -Force | Out-Null
$tar = Join-Path $env:SystemRoot "System32\tar.exe"
if (Test-Path $tar) {
	& $tar -xf (Join-Path $Here "app.zip") -C $App
	if ($LASTEXITCODE -ne 0) { Stop-Setup "Could not unpack app.zip." }
} else {
	Expand-Archive -Path (Join-Path $Here "app.zip") -DestinationPath $App
}
if (-not (Test-Path (Join-Path $App "node_modules\next\dist\bin\next"))) { Stop-Setup "app.zip did not unpack completely." }
Ok "app unpacked"

# ---------------------------------------------------------------------------
Step "5/8 Creating the data folders"
New-Item -ItemType Directory -Path $Uploads, $ScanDb -Force | Out-Null
$sourceUploads = Join-Path $Here "Uploads"
if (Test-Path $sourceUploads) {
	Copy-Item -Path (Join-Path $sourceUploads "*") -Destination $Uploads -Recurse -Force
	Ok "copied the uploaded files"
}
# The same lock the office server uses (deploy/README.md section 2), with this
# Windows user in place of the service account, because start.bat runs as you.
$me = "$env:USERDOMAIN\$env:USERNAME"
& icacls.exe $Data /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "${me}:(OI)(CI)M" | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host "   Note: could not restrict $Data to $me. The app still works." -ForegroundColor Yellow }
else { Ok "$Data is private to $me, SYSTEM and Administrators" }

# ---------------------------------------------------------------------------
Step "6/8 Downloading virus signatures (a few minutes the first time)"
$freshConf = Join-Path $Scanner "freshclam.conf"
Set-Content -Path $freshConf -Encoding ASCII -Value @(
	"DatabaseDirectory $ScanDb",
	"DatabaseMirror database.clamav.net"
)
& $Freshclam "--config-file=$freshConf"
if (-not (Get-ChildItem $ScanDb -Filter "main.*" -ErrorAction SilentlyContinue)) {
	Stop-Setup "freshclam did not download the signatures. Check the internet connection, then run cleanup.bat and setup.bat again."
}
Ok "signatures in $ScanDb"

# ---------------------------------------------------------------------------
Step "7/8 Creating the database and loading the copy"
$bytes = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$twdPassword = -join ($bytes | ForEach-Object { $_.ToString("x2") })
$null = Invoke-Sql "CREATE ROLE twd LOGIN PASSWORD '$twdPassword'"
$null = Invoke-Sql "CREATE DATABASE twd OWNER twd ENCODING 'UTF8' TEMPLATE template0"
& $PgRestore -U postgres -h 127.0.0.1 -p 5432 -d twd --no-owner --no-privileges --role=twd --exit-on-error (Join-Path $Here "twd-test.dump")
if ($LASTEXITCODE -ne 0) { Stop-Setup "Loading twd-test.dump failed (message above). Run cleanup.bat, then setup.bat again." }
$users = (& $Psql -U postgres -h 127.0.0.1 -p 5432 -d twd -tAc "select count(*) from users").Trim()
Ok "database twd loaded ($users accounts)"
Remove-Item Env:\PGPASSWORD

# ---------------------------------------------------------------------------
Step "8/8 Writing the app's settings"
$slash = { param($p) $p.Replace("\", "/") }
$envFile = Join-Path $App ".env.local"
Set-Content -Path $envFile -Encoding ASCII -Value @(
	"# Written by setup.ps1 for the Windows test install. Holds the database password.",
	"NEXT_PUBLIC_SITE_URL=http://localhost:3000",
	"DATABASE_URL=postgresql://twd:$twdPassword@127.0.0.1:5432/twd",
	"DIRECT_URL=postgresql://twd:$twdPassword@127.0.0.1:5432/twd",
	"DOCUMENT_STORAGE_ROOT=""$(& $slash $Uploads)""",
	"DOCUMENT_SCANNER_EXECUTABLE=""$(& $slash $Clamscan)""",
	"DOCUMENT_SCANNER_DATABASE=""$(& $slash $ScanDb)""",
	"DOCUMENT_MIN_FREE_MIB=512",
	"PG_DUMP_EXECUTABLE=""$(& $slash (Join-Path $PgDir 'pg_dump.exe'))""",
	"PG_RESTORE_EXECUTABLE=""$(& $slash $PgRestore)"""
)
& icacls.exe $envFile /inheritance:r /grant:r "*S-1-5-18:F" "*S-1-5-32-544:F" "${me}:F" | Out-Null
Copy-Item (Join-Path $Here "start.bat") $Root -Force
Ok "settings written to $envFile"

# ---------------------------------------------------------------------------
Step "Checking the file storage and the virus scanner"
Write-Host "   (Windows Security may warn about a test virus file. That is expected: it is the"
Write-Host "    harmless EICAR test string the check uses to prove the scanner works.)"
Push-Location $App
& $Node scripts\storage-check.mjs
$checkOk = ($LASTEXITCODE -eq 0)
Pop-Location
if ($checkOk) { Ok "storage and scanner work" }
else { Write-Host "   The check reported a problem (above). The app will still start; send the message to the developer." -ForegroundColor Yellow }

Write-Host ""
Write-Host "Setup finished." -ForegroundColor Green
Write-Host "Start the system by double-clicking start.bat (here, or in $Root)."
Write-Host "Then sign in with the same username and password as on the Mac."
