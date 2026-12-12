@echo off
setlocal
title Avid
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run_all.ps1" %*
if errorlevel 1 (
    echo.
    pause
    exit /b 1
)
