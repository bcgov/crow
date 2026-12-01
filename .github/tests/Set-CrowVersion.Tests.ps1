[CmdletBinding()]
param()

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$versionScript = Join-Path $repoRoot '.apm\skills\crow-release\scripts\Set-CrowVersion.ps1'
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) "crow-version-tests-$([guid]::NewGuid())"
$encoding = [System.Text.UTF8Encoding]::new($false)

function Initialize-VersionFixture {
    param(
        [string]$PluginVersion = '0.9.9',
        [string]$ReadmeContent = 'Crow 0.9.9 archive 0.9.9.zip; keep 10.9.9 and 0.9.90.'
    )

    [System.IO.Directory]::CreateDirectory((Join-Path $tempRoot '.github\plugin')) | Out-Null
    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot 'apm.yml'), "name: example`nversion: 0.9.9`n", $encoding)
    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot '.github\plugin\plugin.json'), "{`"version`":`"$PluginVersion`"}", $encoding)
    [System.IO.File]::WriteAllText(
        (Join-Path $tempRoot 'README.md'), $ReadmeContent, $encoding)
}

function Get-FixtureContent {
    foreach ($path in @('apm.yml', '.github\plugin\plugin.json', 'README.md')) {
        [System.IO.File]::ReadAllText((Join-Path $tempRoot $path))
    }
}

function Assert-RejectedWithoutWrite {
    param([scriptblock]$Action, [string]$Pattern)

    $before = @(Get-FixtureContent)
    $rejected = $false
    try {
        & $Action | Out-Null
    }
    catch {
        if ($_.Exception.Message -notmatch $Pattern) {
            throw
        }
        $rejected = $true
    }
    if (-not $rejected) {
        throw "Expected failure matching '$Pattern'."
    }
    if (@(Compare-Object $before @(Get-FixtureContent)).Count -ne 0) {
        throw 'Rejected version update changed a file.'
    }
}

try {
    foreach ($case in @(
        @{ Bump = 'Patch'; Expected = '0.9.10' },
        @{ Bump = 'Minor'; Expected = '0.10.0' },
        @{ Bump = 'Major'; Expected = '1.0.0' }
    )) {
        Initialize-VersionFixture
        $result = & $versionScript -RepoRoot $tempRoot -Bump $case.Bump -ConfirmMajor -Confirm:$false
        $apm = [System.IO.File]::ReadAllText((Join-Path $tempRoot 'apm.yml'))
        $plugin = [System.IO.File]::ReadAllText(
            (Join-Path $tempRoot '.github\plugin\plugin.json')) | ConvertFrom-Json
        $readme = [System.IO.File]::ReadAllText((Join-Path $tempRoot 'README.md'))
        if ($result.PreviousVersion -ne '0.9.9' -or $result.Version -ne $case.Expected -or
            $apm -notmatch "(?m)^version: $([regex]::Escape($case.Expected))\s*$" -or
            $plugin.version -ne $case.Expected -or
            $readme -cne "Crow $($case.Expected) archive $($case.Expected).zip; keep 10.9.9 and 0.9.90.") {
            throw "$($case.Bump) did not synchronize the version or preserve unrelated version text."
        }
    }

    Initialize-VersionFixture
    Assert-RejectedWithoutWrite {
        & $versionScript -RepoRoot $tempRoot -Bump Major -Confirm:$false
    } 'requires an explicit user decision'

    Initialize-VersionFixture -PluginVersion '0.9.8'
    Assert-RejectedWithoutWrite {
        & $versionScript -RepoRoot $tempRoot -Bump Patch -Confirm:$false
    } 'plugin.json does not contain the current version'

    Initialize-VersionFixture -ReadmeContent 'Crow 0.9.8'
    Assert-RejectedWithoutWrite {
        & $versionScript -RepoRoot $tempRoot -Bump Patch -Confirm:$false
    } 'README.md does not contain the current version'

    Initialize-VersionFixture
    [System.IO.File]::WriteAllText((Join-Path $tempRoot 'apm.yml'), "version: invalid`n", $encoding)
    Assert-RejectedWithoutWrite {
        & $versionScript -RepoRoot $tempRoot -Bump Patch -Confirm:$false
    } 'does not contain a supported semantic version'

    Initialize-VersionFixture
    $before = @(Get-FixtureContent)
    & $versionScript -RepoRoot $tempRoot -Bump Patch -WhatIf | Out-Null
    if (@(Compare-Object $before @(Get-FixtureContent)).Count -ne 0) {
        throw 'WhatIf changed version files.'
    }
    Write-Information 'Crow version synchronization tests passed.' -InformationAction Continue
}
finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}

exit 0
