@echo off
setlocal
:menu
echo.
echo 1. Start website
echo 2. Stop all Plan Designer services
echo 3. Exit launcher
choice /c 123 /n /m "Select [1-3]: "
if errorlevel 3 exit /b 0
if errorlevel 2 (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Manage.ps1" -Action Stop
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Manage.ps1" -Action Start
)
goto menu
