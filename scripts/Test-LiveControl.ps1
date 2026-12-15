[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri] $EnvironmentUrl,
    [Parameter(Mandatory)][guid] $ProjectId,
    [Parameter(Mandatory)][guid] $ExpectedOrganizationId
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (-not $EnvironmentUrl.IsAbsoluteUri -or $EnvironmentUrl.Scheme -ne 'https' -or
    $EnvironmentUrl.UserInfo -or $EnvironmentUrl.AbsolutePath -ne '/' -or $EnvironmentUrl.Query -or $EnvironmentUrl.Fragment) {
    throw 'EnvironmentUrl must be an HTTPS origin without credentials, path, query, or fragment.'
}
$EnvironmentUrl = $EnvironmentUrl.GetLeftPart([UriPartial]::Authority)
$response = & az account get-access-token --resource $EnvironmentUrl --output json
if ($LASTEXITCODE -ne 0) { throw 'Target token acquisition failed; no login or account changes were attempted.' }
$token = ($response | ConvertFrom-Json).accessToken
$who = Invoke-RestMethod -Uri "$EnvironmentUrl/api/data/v9.2/WhoAmI" -Headers @{ Authorization = "Bearer $token" }
if ([guid]$who.OrganizationId -ne $ExpectedOrganizationId) { throw 'Unexpected target organization.' }
$previousToken = $env:WBS_LIVE_TOKEN
Push-Location (Join-Path $root 'src\pcf')
try {
    $env:WBS_LIVE_TOKEN = $token
    $output = & node --import tsx (Join-Path $PSScriptRoot 'Test-LiveControl.mjs') $EnvironmentUrl $ProjectId
    if ($LASTEXITCODE -ne 0) { throw 'Live production-DAL assertions failed.' }
    $output
} finally {
    $env:WBS_LIVE_TOKEN = $previousToken
    Pop-Location
}
