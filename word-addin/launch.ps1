param(
    [ValidateSet('start', 'prepare', 'open', 'stop', 'check')]
    [string] $Action = 'start'
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Get-CertificateTrust($certificate) {
    $thumbprint = $certificate.Thumbprint
    return (Test-Path -LiteralPath "Cert:\CurrentUser\Root\$thumbprint") -or
        (Test-Path -LiteralPath "Cert:\LocalMachine\Root\$thumbprint")
}

function Read-OfficeCertificate {
    $path = Join-Path $env:USERPROFILE '.office-addin-dev-certs\ca.crt'
    if (Test-Path -LiteralPath $path) {
        return [Security.Cryptography.X509Certificates.X509Certificate2]::new($path)
    }
}

function Confirm-OfficeCertificate($nodePath) {
    $certificate = Read-OfficeCertificate
    if (-not $certificate -or $certificate.NotAfter -le (Get-Date)) {
        Write-Host 'Setting up the Microsoft Office localhost certificate. Approve the Windows prompt to continue.'
        & $nodePath 'node_modules\office-addin-dev-certs\cli.js' install
        if ($LASTEXITCODE -ne 0) { throw 'The Office localhost certificate could not be set up.' }
        $certificate = Read-OfficeCertificate
    }
    if (-not $certificate) { throw 'The Office localhost certificate is missing.' }
    if (-not (Get-CertificateTrust $certificate)) {
        $name = $certificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
        if ($name -ne 'Developer CA for Microsoft Office Add-ins' -or $certificate.Subject -ne $certificate.Issuer -or
            $certificate.NotBefore -gt (Get-Date)) {
            throw 'The existing Office localhost certificate is invalid.'
        }
        $certPath = Join-Path $env:USERPROFILE '.office-addin-dev-certs\ca.crt'
        Write-Host 'Word needs to trust the Microsoft Office localhost certificate. Choose Yes in the Windows security prompt.'
        & "$env:SystemRoot\System32\certutil.exe" -user -addstore Root $certPath
        if ($LASTEXITCODE -ne 0 -or -not (Get-CertificateTrust $certificate)) {
            throw 'Windows still does not trust the Office certificate. Run Start Avid Word again to approve it.'
        }
    }
}

try {
    $portableNode = Join-Path $PSScriptRoot '.runtime\node.exe'
    $node = if (Test-Path -LiteralPath $portableNode) { Get-Item -LiteralPath $portableNode }
    else { Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1 }

    if (-not $node) {
        throw 'Node.js 22 or later is needed. Install Node.js with npm, then open this launcher again.'
    }
    $nodePath = if ($node -is [System.IO.FileInfo]) { $node.FullName } else { $node.Source }
    $version = & $nodePath --version
    $major = if ($version -match '^v(\d+)\.') { [int]$Matches[1] } else { 0 }
    if ($LASTEXITCODE -ne 0 -or $major -lt 22) { throw 'Avid for Word needs Node.js 22 or later.' }
    $env:Path = (Split-Path -Parent $nodePath) + ';' + $env:Path

    $officeCli = Join-Path $PSScriptRoot 'node_modules\office-addin-debugging\cli.js'
    if (-not (Test-Path -LiteralPath $officeCli)) {
        if ($Action -notin @('start', 'prepare')) { throw 'Run the Windows setup before using this command.' }
        $npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $npm) { throw 'Avid needs npm once to install the Word add-in dependencies. Install Node.js with npm, then open this launcher again.' }
        & $npm.Source ci
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    if ($Action -eq 'check') {
        Write-Output "Using Node.js $version"
        $certificate = Read-OfficeCertificate
        if ($certificate) { Write-Output "Office localhost certificate trusted: $(Get-CertificateTrust $certificate)" }
        else { Write-Output 'Office localhost certificate is missing.' }
        & $nodePath 'node_modules\office-addin-manifest\cli.js' info 'manifest.xml'
    } elseif ($Action -eq 'prepare') {
        Confirm-OfficeCertificate $nodePath
        exit 0
    } elseif ($Action -eq 'open') {
        & $nodePath $officeCli start 'manifest.xml' desktop --app word --no-live-reload --no-debug
    } elseif ($Action -eq 'stop') {
        & $nodePath $officeCli stop 'manifest.xml'
    } else {
        Confirm-OfficeCertificate $nodePath
        & $nodePath $officeCli start 'manifest.xml' desktop --app word --dev-server 'node server.mjs' --dev-server-port 3010 --no-live-reload --no-debug
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        try {
            $page = Invoke-WebRequest 'https://localhost:3010/?_host_Info=Word%24Win32%2416.0%24en-US' -UseBasicParsing -TimeoutSec 5
            if ($page.Content -notlike '*<title>Avid for Word</title>*') { throw 'Port 3010 belongs to another server.' }
        } catch {
            if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) {
                throw 'An older Avid Word server is running. Close the node server.mjs window, then open Start Avid Word again.'
            }
            throw "Word cannot open the Avid HTTPS page. $($_.Exception.Message)"
        }
        Write-Host 'Avid is ready. Open Home > Avid, or click Restart in an already open Avid pane.'
    }
    exit $LASTEXITCODE
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
