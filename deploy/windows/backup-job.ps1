<#
.SYNOPSIS
  Nightly consistent backup of the TWD document repository (Windows backend PC).

.DESCRIPTION
  Stops the application so the database and the document files are captured at
  the same instant, runs `repository backup`, and restarts the application in a
  finally block whatever happened. Only after a successful restart does it verify
  the new set and prune old ones, so a failed night never deletes older backups.
  One line per step goes to the log; a non-zero exit code marks the scheduled
  task as failed and `repository health` reports a stale backup the next morning.
#>
param(
  [Parameter(Mandatory = $true)][string] $ActorId,
  [string] $AppDirectory = "C:\TWD-App\current",
  [string] $Node = "C:\Program Files\nodejs\node.exe",
  [string] $AppService = "twd-app",
  [string] $LogFile = "D:\TWD-Repository\Logs\backup.log"
)

function Write-Log([string] $Message) {
  Add-Content -LiteralPath $LogFile -Value ("{0} {1}" -f (Get-Date -Format "yyyy-MM-ddTHH:mm:sszzz"), $Message)
}

function Invoke-Repository([string[]] $Arguments) {
  # Native stderr must not become a terminating error; the exit code decides.
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { $output = & $Node "scripts/repository.mjs" @Arguments 2>&1; $code = $LASTEXITCODE }
  finally { $ErrorActionPreference = $previous }
  $output | ForEach-Object { Write-Log ("  " + $_) }
  if ($code -ne 0) { throw "repository $($Arguments[0]) exited with code $code" }
}

$ErrorActionPreference = "Stop"
$failed = $false
Set-Location -LiteralPath $AppDirectory
try {
  Write-Log "Backup starting; stopping $AppService."
  Stop-Service -Name $AppService
  Invoke-Repository @("backup", "--apply", "--writes-stopped", "--actor", $ActorId)
  Write-Log "Backup set written."
} catch {
  $failed = $true
  Write-Log "BACKUP FAILED: $($_.Exception.Message)"
} finally {
  try { Start-Service -Name $AppService; Write-Log "$AppService restarted." }
  catch { $failed = $true; Write-Log "RESTART FAILED: $($_.Exception.Message) Start the service manually now." }
}

if (-not $failed) {
  try {
    Invoke-Repository @("verify", "--latest")
    Invoke-Repository @("prune", "--apply")
    Write-Log "Backup verified; sets outside the retention policy pruned."
  } catch {
    $failed = $true
    Write-Log "VERIFY OR PRUNE FAILED: $($_.Exception.Message) Older sets were kept."
  }
}

if ($failed) { exit 1 }
exit 0
