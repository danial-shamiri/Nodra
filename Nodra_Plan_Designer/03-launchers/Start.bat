@echo off
setlocal
"%~dp0..\02-tools\runtime\win-x64\node.exe" "%~dp0..\02-tools\serve.cjs" --open
if errorlevel 1 (
  pause
  exit /b 1
)
