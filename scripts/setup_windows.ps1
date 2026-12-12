param(
    [switch] $Check,
    [switch] $Rewrites,
    [switch] $Models,
    [switch] $InstallPrerequisites
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $project 'backend'
$runtime = Join-Path $project '.runtime'
$legacy = [IO.Path]::GetFullPath((Join-Path $project '..\..\work'))
$venv = Join-Path $backend '.venv\Scripts\python.exe'
$envFile = Join-Path $backend '.env'
$languages = 'LanguageTool-6.6'
$withRewrites = $Rewrites -or $Models

function Find-File([string[]] $Candidates) {
    foreach ($candidate in $Candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) { return $candidate }
    }
}

function Find-Command($Name) {
    (Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
}

function Find-Python {
    $py = Find-Command 'py.exe'
    if ($py) {
        $path = & $py -3.11 -c 'import sys; print(sys.executable)' 2>$null
        if ($LASTEXITCODE -eq 0 -and $path) { return [string]$path }
    }
    $python = Find-File @((Find-Command 'python.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python311\python.exe'), (Join-Path $legacy 'py311\python.exe'))
    if ($python) {
        $version = & $python --version 2>$null
        if ($LASTEXITCODE -eq 0 -and $version -match '^Python 3\.11\.') { return $python }
    }
}

function Find-Toolchain {
    $node = Find-File @((Join-Path $env:ProgramFiles 'nodejs\node.exe'), (Find-Command 'node.exe'), (Join-Path $project 'word-addin\.runtime\node.exe'))
    if ($node) {
        $version = & $node --version
        $number = if ($version -match '^v(\d+\.\d+\.\d+)') { [version]$Matches[1] } else { [version]'0.0' }
        if ($LASTEXITCODE -ne 0 -or $number -lt [version]'22.12') { $node = $null }
    }
    $javaHome = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin\java.exe' }
    $bundledJava = Get-ChildItem -Path (Join-Path $legacy 'jre17\*\bin\java.exe') -File -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
    $java = Find-File @($javaHome, (Join-Path $runtime 'jre17\bin\java.exe'), $bundledJava, (Join-Path $legacy 'jre17\bin\java.exe'), (Find-Command 'java.exe'))
    if ($java) {
        $version = @(& $java --version)[0]
        $major = if ($version -match '^(?:openjdk|java) (\d+)') { [int]$Matches[1] } else { 0 }
        if ($LASTEXITCODE -ne 0 -or $major -lt 17) { $java = $null }
    }
    $npm = if ($node) { Find-File @((Join-Path (Split-Path -Parent $node) 'npm.cmd'), (Find-Command 'npm.cmd')) }
    $python = Find-File @($venv)
    if (-not $python) { $python = Find-Python }
    return @{
        Python = $python
        Node = $node
        Npm = $npm
        Java = $java
        Ollama = Find-File @((Join-Path $runtime 'ollama\ollama.exe'), (Join-Path $legacy 'ollama-portable\ollama.exe'), (Find-Command 'ollama.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'))
    }
}

function Run-Checked($Executable, [string[]] $Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$([IO.Path]::GetFileName($Executable)) exited with code $LASTEXITCODE." }
}

function Ensure-LanguageTool {
    $bundle = Join-Path $runtime $languages
    $oldBundle = Join-Path $legacy $languages
    foreach ($candidate in $bundle, $oldBundle) {
        if ((Test-Path (Join-Path $candidate 'languagetool-server.jar')) -and (Test-Path (Join-Path $candidate 'libs'))) {
            Write-Host "Using LanguageTool at $candidate"
            return
        }
    }
    $archive = Join-Path $runtime "$languages.zip"
    $checksum = '53600506B399BB5FFE1E4C8DEC794FD378212F14AAF38CCEF9B6F89314D11631'
    if (-not (Test-Path $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $checksum) {
        Write-Host 'Downloading LanguageTool 6.6 from LanguageTool.org...'
        Invoke-WebRequest "https://languagetool.org/download/$languages.zip" -UseBasicParsing -OutFile $archive -TimeoutSec 900
    }
    if ((Get-FileHash -LiteralPath $archive).Hash -ne $checksum) { throw 'The LanguageTool archive failed its SHA-256 check.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $runtime -Force
    if (-not (Test-Path (Join-Path $bundle 'languagetool-server.jar'))) { throw 'LanguageTool did not unpack correctly.' }
}

function Prepare-JavaScript($Name, $ReadyFile, $Build, $Tools) {
    Push-Location -LiteralPath (Join-Path $project $Name)
    try {
        if (Test-Path -LiteralPath $ReadyFile) {
            Write-Host "$Name is already prepared."
            return
        }
        if (-not $Tools.Node -or -not $Tools.Npm) { throw 'Install Node.js 22.12 or newer with npm to build the web, extension, and Word files.' }
        Run-Checked $Tools.Npm @('ci', '--no-audit', '--no-fund')
        if ($Build) { Run-Checked $Tools.Npm @('run', 'build') }
        if (-not (Test-Path -LiteralPath $ReadyFile)) { throw "$Name setup did not produce $ReadyFile." }
    } finally { Pop-Location }
}

function Install-Models {
    Run-Checked $venv @('-m', 'pip', 'install', '-r', 'requirements-style.txt', '-r', 'requirements-gec.txt')
    Run-Checked $venv @('-m', 'spacy', 'download', 'en_core_web_sm')
    $savedPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'SilentlyContinue'
        & $venv -m pip show torch 2>$null | Out-Null
        $torchInstalled = $LASTEXITCODE -eq 0
    } finally { $ErrorActionPreference = $savedPreference }
    if (-not $torchInstalled) {
        Run-Checked $venv @('-m', 'pip', 'install', 'torch==2.10.0', '--index-url', 'https://download.pytorch.org/whl/cpu')
    }
    $hf = Join-Path $backend '.venv\Scripts\hf.exe'
    Run-Checked $hf @('download', 'vennify/t5-base-grammar-correction', '--revision', '9e4a09d21dca1072a69302df9261289d03c3ed78', '--local-dir', 'models/t5-base-grammar-correction', '--include', '*.json', '*.model', 'pytorch_model.bin')
    Run-Checked $hf @('download', 'bhadresh-savani/distilbert-base-uncased-emotion', '--revision', '98864ce5bb9cb58a41e882e62f1d8e55173b5ac6', '--local-dir', 'models/distilbert-emotion', '--include', '*.json', 'vocab.txt', 'model.safetensors')
}

try {
    $tools = Find-Toolchain
    if ($Check) {
        foreach ($key in 'Python', 'Node', 'Npm', 'Java', 'Ollama') {
            $value = if ($tools[$key]) { $tools[$key] } else { 'Missing' }
            Write-Host "${key}: $value"
        }
        if (Test-Path -LiteralPath $venv) {
            Push-Location -LiteralPath $backend
            try { Run-Checked $venv @('-B', 'launcher.py', '--status') } finally { Pop-Location }
        }
        exit 0
    }

    if ($InstallPrerequisites) {
        $winget = Find-Command 'winget.exe'
        if (-not $winget) { throw 'WinGet is unavailable. Install the prerequisites listed in README.md.' }
        $packages = @{ Python = 'Python.Python.3.11'; Node = 'OpenJS.NodeJS.LTS'; Java = 'EclipseAdoptium.Temurin.17.JDK'; Ollama = 'Ollama.Ollama' }
        $targets = @('Python', 'Node', 'Java')
        if ($withRewrites) { $targets += 'Ollama' }
        foreach ($key in $targets) {
            if (-not $tools[$key] -or ($key -eq 'Node' -and -not $tools.Npm)) {
                Run-Checked $winget @('install', '--id', $packages[$key], '--exact', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements')
            }
        }
        $env:Path += ';' + [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
        if (-not $env:JAVA_HOME) {
            $env:JAVA_HOME = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'Machine')
        }
        $tools = Find-Toolchain
    }

    if (-not $tools.Python -or -not $tools.Java -or ($withRewrites -and -not $tools.Ollama)) {
        throw 'Install Python 3.11, Java 17 or later, and Ollama if enabling rewrites. Use -InstallPrerequisites or see README.md.'
    }
    if ($tools.Node) { $env:Path = (Split-Path -Parent $tools.Node) + ';' + $env:Path }
    [void](New-Item -ItemType Directory -Path $runtime -Force)
    Ensure-LanguageTool

    Push-Location -LiteralPath $backend
    try {
        if (-not (Test-Path -LiteralPath $venv)) { Run-Checked $tools.Python @('-m', 'venv', '.venv') }
        Run-Checked $venv @('-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'requirements.txt')
        Run-Checked $venv @('-B', '-c', 'from app.services.spelling import Spelling; Spelling()')
        if ($Models) { Install-Models }
        if ($withRewrites) { Run-Checked $venv @('-B', '-u', 'launcher.py', '--pull-model') }
        if (-not (Test-Path -LiteralPath $envFile)) {
            $config = Get-Content -LiteralPath '.env.example' -Raw
            if ($withRewrites) { $config = $config.Replace('AVID_REWRITE_ENABLED=false', 'AVID_REWRITE_ENABLED=true') }
            if ($Models) {
                foreach ($name in 'STYLE', 'GEC', 'TONE') {
                    $config = $config.Replace("AVID_${name}_ENABLED=false", "AVID_${name}_ENABLED=true")
                }
            }
            $stream = [IO.File]::Open($envFile, [IO.FileMode]::CreateNew)
            try {
                $bytes = [Text.Encoding]::UTF8.GetBytes($config)
                $stream.Write($bytes, 0, $bytes.Length)
            } finally { $stream.Dispose() }
        } elseif ($withRewrites) {
            Write-Host 'Existing settings are preserved. Enable downloaded engines in backend/.env if they are off.'
        }
        $apiPort = & $venv -B -c 'from app.config import Settings; print(Settings().api_port)'
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the Avid API port from backend/.env.' }
    } finally { Pop-Location }

    $env:VITE_AVID_API_URL = "http://127.0.0.1:$apiPort"
    $env:AVID_API_PORT = [string]$apiPort
    Prepare-JavaScript 'web' 'dist\index.html' $true $tools
    Prepare-JavaScript 'extension' 'dist\manifest.json' $true $tools
    Prepare-JavaScript 'word-addin' 'node_modules\office-addin-debugging\cli.js' $false $tools
    Write-Host "`nSetup complete. Open Start Avid.cmd. Enter W in that window any time to open Word."
} catch {
    Write-Host "Avid setup stopped. $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
