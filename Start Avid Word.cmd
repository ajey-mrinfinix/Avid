@echo off
setlocal
title Avid for Word
if "%~1"=="" (
    call "%~dp0Start Avid.cmd" --word --no-browser
    exit /b
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0word-addin\launch.ps1" %*
if errorlevel 1 (
    echo.
    pause
    exit /b 1
)
