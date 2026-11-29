@echo off
rem TWD document system - prepares this PC to open https://<server name>.
rem Windows asks for administrator permission once (certificate and hosts file).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0client-setup.ps1"
