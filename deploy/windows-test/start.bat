@echo off
rem TWD system - starts the test install and opens it in the browser.
rem Keep the black window open while using the system; close it to stop.
title TWD system (close this window to stop)
set "APP=C:\TWD-Test\app"
set "URL=http://localhost:3000"
if not exist "%APP%\.env.local" (
	echo The system is not installed yet. Run setup.bat first.
	pause
	exit /b 1
)
set "NODE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"

rem Already running (start.bat double-clicked twice)? Just open the page.
powershell.exe -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/login' -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
	echo The TWD system is already running. Opening %URL% ...
	start "" "%URL%"
	timeout /t 3 >nul
	exit /b 0
)

rem Open the browser as soon as the app answers (checked every second, up to 2 minutes),
rem in a hidden helper so this window only shows the app's own messages.
start "" /min powershell.exe -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 120; $i++) { try { Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/login' -TimeoutSec 2 | Out-Null; Start-Process '%URL%'; break } catch { Start-Sleep -Seconds 1 } }"

cd /d "%APP%"
echo Starting the TWD system. The browser opens by itself when it is ready.
echo Keep this window open while you use it. Close it to stop the system.
echo.
"%NODE%" node_modules\next\dist\bin\next start --hostname 127.0.0.1 --port 3000
echo.
echo The system has stopped.
pause
