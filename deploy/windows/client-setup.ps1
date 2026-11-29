<#
.SYNOPSIS
  Prepares one PC to open the TWD document system at https://<server name>.

.DESCRIPTION
  install.ps1 copies this script into <base>\client-setup with two files beside it:
    twd-root.crt          the server's own HTTPS certificate authority (public, not secret)
    client-settings.json  the server's name and LAN address
  Copy that folder to the GM's PC and double-click client-setup.bat. It:
    - trusts the certificate (Edge and Chrome then show no warning),
    - adds "<address>  <name>" to the hosts file so the name can be found,
    - puts a "TWD Documents" shortcut on every user's desktop,
    - checks that the server answers.
  Safe to run again (for example after the server's address changed).
#>
param(
	[string] $SettingsFile = (Join-Path $PSScriptRoot "client-settings.json"),
	[switch] $NoPause
)
$ErrorActionPreference = "Stop"

function Finish([int] $Code) {
	if (-not $NoPause) { Write-Host ""; Read-Host "Press Enter to close" | Out-Null }
	exit $Code
}

$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
	# Trusting a certificate and editing hosts both need an administrator; Windows asks once.
	Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
	exit 0
}

Write-Host "TWD document system - setting up this PC" -ForegroundColor Cyan
try {
	$settings = Get-Content -LiteralPath $SettingsFile -Raw | ConvertFrom-Json
	$name = [string]$settings.ServerName
	$address = [string]$settings.ServerAddress
	[void][Net.IPAddress]::Parse($address)
	if ($name -notmatch "^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$") { throw "bad server name '$name'" }
} catch {
	Write-Host "client-settings.json is missing or damaged ($($_.Exception.Message)). Copy the whole client-setup folder from the server again." -ForegroundColor Red
	Finish 1
}
$certificate = Join-Path $PSScriptRoot "twd-root.crt"
if (-not (Test-Path -LiteralPath $certificate)) {
	Write-Host "twd-root.crt is missing. Copy the whole client-setup folder from the server again." -ForegroundColor Red
	Finish 1
}

# 1. Certificate
& certutil.exe -addstore -f Root $certificate | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host "Windows refused the certificate (certutil exit $LASTEXITCODE)." -ForegroundColor Red; Finish 1 }
Write-Host "   OK  The server's certificate is trusted on this PC" -ForegroundColor Green

# 2. Name lookup
$hosts = Join-Path $env:SystemRoot "System32\drivers\etc\hosts"
try {
	$pattern = "^\s*[0-9A-Fa-f.:]+\s+" + [regex]::Escape($name) + "(\s|$)"
	$lines = @(Get-Content -LiteralPath $hosts -ErrorAction SilentlyContinue | Where-Object { $_ -notmatch $pattern })
	$lines += "$address`t$name`t# TWD document system"
	Set-Content -LiteralPath $hosts -Value $lines -Encoding ASCII
	& ipconfig.exe /flushdns | Out-Null
	Write-Host "   OK  $name points to $address" -ForegroundColor Green
} catch {
	Write-Host "Could not edit $hosts ($($_.Exception.Message)). Antivirus software sometimes blocks this; add the line '$address  $name' by hand." -ForegroundColor Red
	Finish 1
}

# 3. Desktop shortcut for everyone who signs in to this PC
$shortcut = Join-Path $env:PUBLIC "Desktop\TWD Documents.url"
Set-Content -LiteralPath $shortcut -Encoding ASCII -Value @("[InternetShortcut]", "URL=https://$name/")
Write-Host "   OK  'TWD Documents' shortcut on the desktop" -ForegroundColor Green

# 4. Does the server answer?
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$url = "https://$name/login"
$result = 1
try {
	Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15 | Out-Null
	Write-Host "   OK  The TWD system answers at https://$name" -ForegroundColor Green
	$result = 0
} catch {
	$response = $_.Exception.Response
	if ($response) {
		# The connection and the certificate worked; the server said something other than OK.
		$status = [int]$response.StatusCode
		if ($status -eq 502) {
			Write-Host "   NOTE The server answers, but the application is not running yet (normal until the data move is done)." -ForegroundColor Yellow
		} else {
			Write-Host "   NOTE The server answers with HTTP $status." -ForegroundColor Yellow
		}
		$result = 0
	} else {
		Write-Host "   FAIL Could not reach https://$name ($($_.Exception.Message))" -ForegroundColor Red
		Write-Host "        Check: the server PC is on, this PC is on the office network, and the server's"
		Write-Host "        address is still $address (ipconfig on the server)."
	}
}

Write-Host ""
Write-Host "Open https://$name in Edge or Chrome and save it as a bookmark (Ctrl+D)."
Write-Host "Firefox keeps its own certificate list: if it shows a warning, use Edge or Chrome."
Write-Host "Never click through a certificate warning on this system."
Finish $result
