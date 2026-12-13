@echo off
rem Windows launcher: double-click to start the planner.
cd /d "%~dp0"
title Underlap FPL planner

py -3 -c "import sys" >nul 2>nul
if not errorlevel 1 (
  py -3 run.py %*
  goto done
)
python -c "import sys" >nul 2>nul
if not errorlevel 1 (
  python run.py %*
  goto done
)
echo Python was not found on this PC.
echo Install it from https://www.python.org/downloads/
echo During the install, tick "Add python.exe to PATH". Then double-click start.bat again.

:done
echo.
pause
