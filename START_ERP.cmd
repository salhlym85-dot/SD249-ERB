@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 22 or newer and try again.
  pause
  exit /b 1
)
echo.
echo Sumou Finance ERP 4.9.2 - Local access only
echo Keep this window open and visit http://127.0.0.1:8080/
echo.
node server\server.js
pause
