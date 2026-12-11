@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.16 or later and try again.
  pause
  exit /b 1
)
if not exist node_modules\next\package.json (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist node_modules\electron\dist\electron.exe (
  node node_modules\electron\install.js
  if errorlevel 1 goto failed
)
call npm run dev
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
