<#
.SYNOPSIS
  Daily read-only health check of the TWD backend PC.

.DESCRIPTION
  Runs `repository health` and appends its report to the log. Exit code 1 (shown
  as the task's "Last Run Result") means something needs attention: a missed
  backup, stale malware signatures, low disk space, or missing or stuck files.
#>
param(
  [string] $AppDirectory = "C:\TWD-App\current",
  [string] $Node = "C:\Program Files\nodejs\node.exe",
  [string] $LogFile = "D:\TWD-Repository\Logs\health.log"
)
$ErrorActionPreference = "Continue"
Set-Location -LiteralPath $AppDirectory
$output = & $Node "scripts/repository.mjs" "health" 2>&1
$code = $LASTEXITCODE
Add-Content -LiteralPath $LogFile -Value ("{0} exit={1}" -f (Get-Date -Format "yyyy-MM-ddTHH:mm:sszzz"), $code)
$output | ForEach-Object { Add-Content -LiteralPath $LogFile -Value ("  " + $_) }
exit $code
