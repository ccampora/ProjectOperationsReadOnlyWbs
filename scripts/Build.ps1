[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
function Invoke-Checked([scriptblock] $Command) {
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Build command failed with exit code $LASTEXITCODE." }
}
Push-Location (Join-Path $root 'src\pcf')
try {
    Invoke-Checked { npm ci }
    Invoke-Checked { npm run refreshTypes }
    Invoke-Checked { npm run lint }
    Invoke-Checked { npm run typecheck }
    Invoke-Checked { npm test }
    Invoke-Checked { npm run build:production }
} finally {
    Pop-Location
}
Push-Location $root
try {
    Invoke-Checked { dotnet build '.\src\solution\ReadOnlyWbs\ReadOnlyWbs.cdsproj' -c Release }
    & (Join-Path $PSScriptRoot 'Test-Packages.ps1')
} finally {
    Pop-Location
}
