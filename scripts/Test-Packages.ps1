[CmdletBinding()]
param(
    [string] $BuildDirectory = (Join-Path (Split-Path $PSScriptRoot -Parent) 'src\solution\ReadOnlyWbs\bin\Release'),
    [string] $OutputDirectory = (Join-Path (Split-Path $PSScriptRoot -Parent) 'dist')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$packages = @(Get-ChildItem -LiteralPath $BuildDirectory -Filter '*.zip' -File)
if ($packages.Count -ne 2) { throw "Expected exactly two official build packages; found $($packages.Count)." }
$null = New-Item -ItemType Directory -Path $OutputDirectory -Force
$root = Split-Path $PSScriptRoot -Parent
foreach ($notice in @('LICENSE', 'THIRD-PARTY-NOTICES.md')) {
    Copy-Item -LiteralPath (Join-Path $root $notice) -Destination (Join-Path $OutputDirectory $notice) -Force
}
$seenKinds = [Collections.Generic.HashSet[string]]::new()
$results = foreach ($package in $packages) {
    $zip = [IO.Compression.ZipFile]::OpenRead($package.FullName)
    try {
        function Read-Entry([string] $Name) {
            $entry = $zip.GetEntry($Name)
            if (-not $entry) { throw "Missing ZIP entry: $Name" }
            $reader = [IO.StreamReader]::new($entry.Open())
            try { $reader.ReadToEnd() } finally { $reader.Dispose() }
        }
        foreach ($entry in $zip.Entries) {
            if ($entry.FullName -match '\.(xml|js|css|resx|json)$') {
                $text = Read-Entry $entry.FullName
                if ($text -match 'https?://[\w.-]+\.(dynamics\.com|microsoftdynamics\.(us|de|cn))\b' -or
                    $text -match '[A-Z]:[\\/]+Users[\\/]+[^\\/\s"'']+') {
                    throw "Environment endpoint or user-specific path in package entry: $($entry.FullName)"
                }
            }
        }
        # Reading every entry forces decompression, detecting corrupt/truncated payloads.
        foreach ($entry in $zip.Entries) {
            if ($entry.Name) {
                $stream = $entry.Open()
                try { $stream.CopyTo([IO.Stream]::Null) } finally { $stream.Dispose() }
            }
        }
        [xml] $solution = Read-Entry 'solution.xml'
        $manifest = $solution.ImportExportXml.SolutionManifest
        if ($manifest.UniqueName -ne 'ReadOnlyProjectWbs' -or $manifest.Version -ne '1.0.0.25') { throw 'Unexpected solution identity/version.' }
        if ($manifest.Publisher.UniqueName -ne 'ReusableComponents' -or $manifest.Publisher.CustomizationPrefix -ne 'rwbs' -or $manifest.Publisher.CustomizationOptionValuePrefix -ne '72701') { throw 'Unexpected reusable publisher identity.' }
        $kind = switch ([string]$manifest.Managed) {
            '0' { 'unmanaged' }
            '1' { 'managed' }
            default { throw 'Package must have a concrete managed flag, not Both.' }
        }
        if (-not $seenKinds.Add($kind)) { throw "Duplicate $kind package." }
        $components = @($manifest.RootComponents.RootComponent)
        if ($components.Count -ne 1 -or $components[0].type -ne '66' -or $components[0].schemaName -ne 'rwbs_Reusable.ProjectOperations.ReadOnlyWbs') {
            throw 'Expected exactly the WBS custom control root (type 66), with no form/table/app changes.'
        }
        $controlManifests = @($zip.Entries | Where-Object { $_.FullName -match '(^|/)ControlManifest\.xml$' })
        if ($controlManifests.Count -ne 1) { throw 'Expected one packaged PCF manifest.' }
        [xml] $control = Read-Entry $controlManifests[0].FullName
        $definition = $control.manifest.control
        if ($definition.namespace -ne 'Reusable.ProjectOperations' -or $definition.constructor -ne 'ReadOnlyWbs' -or $definition.'control-type' -ne 'virtual' -or $definition.version -ne '1.1.12') { throw 'Unexpected control identity/type/version.' }
        $fluent = @($definition.resources.'platform-library' | Where-Object { $_.name -eq 'Fluent' })
        if ($fluent.Count -ne 1 -or $fluent[0].version -ne '9.46.2') { throw 'Fluent version must match the verified target-supported platform library.' }
        if (-not @($definition.'feature-usage'.'uses-feature' | Where-Object { $_.name -eq 'WebAPI' -and $_.required -eq 'true' }).Count) { throw 'Required WebAPI feature is absent.' }
        if (@($definition.'data-set').Count -gt 0 -and $definition.'data-set') { throw 'Unexpected dataset binding.' }
        if (-not @($definition.property | Where-Object { $_.name -eq 'projectId' -and $_.usage -eq 'input' }).Count) { throw 'Supported projectId input is missing.' }
        $folder = $controlManifests[0].FullName.Substring(0, $controlManifests[0].FullName.LastIndexOf('/') + 1)
        $styles = @($definition.resources.css)
        if ($styles.Count -ne 1 -or $styles[0].path -ne 'css/ReadOnlyWbs.css') { throw 'Expected one combined stylesheet.' }
        $css = Read-Entry ($folder + $styles[0].path)
        if ($css -notmatch '\.wbs-alt-timeline-head' -or $css -notmatch '\.wbs-alt-card' -or $css -notmatch '\.wbs-alt-matrix' -or $css -notmatch '\.wbs-goal-list') { throw 'Combined stylesheet is missing view rules.' }
        foreach ($resource in @($definition.resources.code) + @($definition.resources.css) + @($definition.resources.resx)) {
            if ($resource -and $resource.path -and -not $zip.GetEntry($folder + $resource.path)) { throw "Missing declared control resource: $($resource.path)" }
        }
        $languages = @($definition.resources.resx | ForEach-Object { $_.path } | Sort-Object)
        $expectedLanguages = @('strings/ReadOnlyWbs.1033.resx', 'strings/ReadOnlyWbs.1040.resx', 'strings/ReadOnlyWbs.1046.resx', 'strings/ReadOnlyWbs.2070.resx', 'strings/ReadOnlyWbs.3082.resx') | Sort-Object
        if (Compare-Object $languages $expectedLanguages) { throw 'The packaged localization resources do not match the supported languages.' }
        $dependencies = @($manifest.MissingDependencies.MissingDependency | Where-Object { $_ })
        $destination = Join-Path $OutputDirectory "ReadOnlyProjectWbs_1_0_0_25_$kind.zip"
        Copy-Item -LiteralPath $package.FullName -Destination $destination -Force
        [ordered]@{
            file = [IO.Path]::GetFileName($destination)
            bytes = (Get-Item -LiteralPath $destination).Length
            sha256 = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
            kind = $kind
            solution = [string]$manifest.UniqueName
            version = [string]$manifest.Version
            control = [string]$components[0].schemaName
            missingDependencyEntries = $dependencies.Count
            packageIntegrity = 'passed'
            packageInventory = 'passed'
            importAndRuntime = 'Package validation only; this version has not been deployed or runtime-verified.'
        }
    } finally {
        $zip.Dispose()
    }
}
$results | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'package-verification.json') -Encoding utf8
$checksums = @($results | ForEach-Object { "$($_.sha256)  $($_.file)" })
foreach ($notice in @('LICENSE', 'THIRD-PARTY-NOTICES.md')) {
    $checksums += "$((Get-FileHash -LiteralPath (Join-Path $OutputDirectory $notice) -Algorithm SHA256).Hash)  $notice"
}
$checksums | Set-Content -LiteralPath (Join-Path $OutputDirectory 'SHA256SUMS.txt') -Encoding ascii
$results | ConvertTo-Json -Depth 4
