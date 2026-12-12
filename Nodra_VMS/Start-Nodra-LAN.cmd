@echo off
setlocal
title Nodra VMS - LAN
cd /d "%~dp0"
set "NODRA_PYTHON=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not exist "%NODRA_PYTHON%" set "NODRA_PYTHON=python"
if exist ".venv\Scripts\python.exe" set "NODRA_PYTHON=%CD%\.venv\Scripts\python.exe"
"%NODRA_PYTHON%" 01-server\service_menu.py --lan
set "NODRA_EXIT=%ERRORLEVEL%"
if not "%NODRA_EXIT%"=="0" pause
exit /b %NODRA_EXIT%
