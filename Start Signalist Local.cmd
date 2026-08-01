@echo off
cd /d "%~dp0"
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 3; Start-Process 'http://localhost:3000'"
echo.
echo Signalist Local is starting at http://localhost:3000
echo Keep this window open while using the website.
echo Press Ctrl+C to stop the local server.
echo.
call npm run local
