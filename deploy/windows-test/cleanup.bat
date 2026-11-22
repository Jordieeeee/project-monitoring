@echo off
rem TWD system - removes the test install. Double-click to run cleanup.ps1.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0cleanup.ps1"
echo.
pause
