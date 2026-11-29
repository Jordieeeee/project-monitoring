<#
.SYNOPSIS
  Registers the three scheduled tasks the TWD backend PC depends on.

.DESCRIPTION
  - TWD nightly backup           02:00 daily, deploy\windows\backup-job.ps1
  - TWD malware signature update  00:17, 06:17, 12:17, 18:17, freshclam
  - TWD health check             07:30 daily, deploy\windows\health-check.ps1
  All run as SYSTEM, which the storage ACL grants (deploy\README.md). Re-running
  replaces the tasks. Run from an elevated PowerShell prompt.

.PARAMETER ActorId
  The user id of an active TWD Admin. Backups are recorded against this person.
  Optional only so install.ps1 can register the other two tasks before the data
  has been moved (no Admin exists yet); without it the backup task is skipped.
#>
param(
  [string] $ActorId,
  [string] $AppDirectory = "C:\TWD-App\current",
  [string] $Node = "C:\Program Files\nodejs\node.exe",
  [string] $Freshclam = "C:\Program Files\ClamAV\freshclam.exe",
  [string] $FreshclamConfig = "D:\TWD-Repository\Scanner\freshclam.conf",
  [string] $LogDirectory = "D:\TWD-Repository\Logs"
)
$ErrorActionPreference = "Stop"
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3)
$script = Join-Path $AppDirectory "deploy\windows"

if ($ActorId) {
  $backup = New-ScheduledTaskAction -Execute "powershell.exe" -Argument (
    "-NoProfile -ExecutionPolicy Bypass -File `"$script\backup-job.ps1`" -ActorId $ActorId " +
    "-AppDirectory `"$AppDirectory`" -Node `"$Node`" -LogFile `"$LogDirectory\backup.log`"")
  Register-ScheduledTask -TaskName "TWD nightly backup" -Action $backup -Principal $principal -Settings $settings `
    -Trigger (New-ScheduledTaskTrigger -Daily -At "02:00") -Force | Out-Null
}

# Uploads stop when signatures are older than three days; four checks a day keep well clear.
$update = New-ScheduledTaskAction -Execute $Freshclam -Argument "--config-file=`"$FreshclamConfig`""
$times = "00:17", "06:17", "12:17", "18:17" | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
Register-ScheduledTask -TaskName "TWD malware signature update" -Action $update -Principal $principal -Settings $settings `
  -Trigger $times -Force | Out-Null

$health = New-ScheduledTaskAction -Execute "powershell.exe" -Argument (
  "-NoProfile -ExecutionPolicy Bypass -File `"$script\health-check.ps1`" " +
  "-AppDirectory `"$AppDirectory`" -Node `"$Node`" -LogFile `"$LogDirectory\health.log`"")
Register-ScheduledTask -TaskName "TWD health check" -Action $health -Principal $principal -Settings $settings `
  -Trigger (New-ScheduledTaskTrigger -Daily -At "07:30") -Force | Out-Null

if ($ActorId) { Write-Output "Registered: TWD nightly backup, TWD malware signature update, TWD health check." }
else { Write-Output "Registered: TWD malware signature update, TWD health check. Nightly backup skipped (no -ActorId)." }
