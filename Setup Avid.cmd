@echo off
setlocal
title Avid Windows Setup
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup_windows.ps1" %*
set "result=%errorlevel%"
if "%~1"=="" pause
exit /b %result%
