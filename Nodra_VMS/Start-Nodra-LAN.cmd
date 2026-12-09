@echo off
setlocal
cd /d "%~dp0"
set "NODRA_PYTHON=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not exist "%NODRA_PYTHON%" set "NODRA_PYTHON=python"
"%NODRA_PYTHON%" 01-server\launch.py --lan
if errorlevel 1 (
    echo Nodra VMS could not start on the private LAN address.
    pause
)
