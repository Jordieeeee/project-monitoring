<#
  TWD system - removes the Windows TEST install. Start it with cleanup.bat.

  Deletes C:\TWD-Test (app, uploaded files, virus signatures) and the
  PostgreSQL database and user called "twd". Node.js, PostgreSQL and ClamAV
  stay installed; remove them in Settings > Apps if they are not wanted.
  Close the start.bat window first, or the database cannot be removed.
#>
$ErrorActionPreference = "Stop"
$Root = "C:\TWD-Test"

Write-Host "TWD system - remove the test install" -ForegroundColor Cyan
Write-Host "This permanently deletes:"
Write-Host "  - the folder $Root (the app and every uploaded file in it)"
Write-Host "  - the PostgreSQL database 'twd' and the PostgreSQL user 'twd'"
Write-Host "Close the start.bat window first."
Write-Host ""
$answer = Read-Host "Type DELETE to continue"
if ($answer -cne "DELETE") { Write-Host "Nothing was removed."; exit 0 }

$pgBin = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
	Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if ($pgBin) {
	$secure = Read-Host "postgres password" -AsSecureString
	$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
	& $pgBin.FullName -U postgres -h 127.0.0.1 -p 5432 -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS twd WITH (FORCE)" -c "DROP ROLE IF EXISTS twd"
	$dbOk = ($LASTEXITCODE -eq 0)
	Remove-Item Env:\PGPASSWORD
	if ($dbOk) { Write-Host "Removed the twd database and user." -ForegroundColor Green }
	else { Write-Host "Could not remove the database (message above). Check the password and try again." -ForegroundColor Yellow }
} else {
	Write-Host "PostgreSQL is not installed; no database to remove."
}

if (Test-Path $Root) {
	# rd copes with node_modules' long paths better than Remove-Item.
	& cmd.exe /c "rd /s /q `"$Root`""
	if (Test-Path $Root) { Write-Host "Could not delete all of $Root. Close start.bat and any window open in it, then run cleanup.bat again." -ForegroundColor Yellow }
	else { Write-Host "Deleted $Root." -ForegroundColor Green }
} else {
	Write-Host "$Root does not exist."
}
Write-Host ""
Write-Host "Also delete the package folder (Desktop or USB) if you no longer need it: it holds a copy of the database."
