@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo Building Tandem client bundle...
  call npm run build
)

powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 5180 -State Listen -ErrorAction SilentlyContinue)) { exit 1 }"
if errorlevel 1 (
  echo Starting Tandem server on http://localhost:5180 ...
  start "Tandem Server" /MIN cmd /c "cd /d ""%~dp0"" && npm start"
  timeout /t 2 /nobreak >nul
)

start "" "http://localhost:5180"
endlocal
