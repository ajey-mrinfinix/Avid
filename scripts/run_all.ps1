$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $project 'backend'
$python = Join-Path $backend '.venv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $python)) {
    Write-Host 'Avid needs its one-time Windows setup. Open Setup Avid.cmd first.' -ForegroundColor Red
    exit 1
}

Set-Location -LiteralPath $backend
& $python -B -u 'launcher.py' @args
exit $LASTEXITCODE
