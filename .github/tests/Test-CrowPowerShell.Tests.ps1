[CmdletBinding()]
param()

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$validator = Join-Path $PSScriptRoot '..\scripts\Test-CrowPowerShell.ps1'
$fixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) "crow-powershell-lint-$([guid]::NewGuid())"
$encoding = [System.Text.UTF8Encoding]::new($false)

function Assert-LintFailure {
    param([string]$Rule)

    $lintWarnings = @()
    try {
        & $validator -RepoRoot $fixtureRoot -WarningVariable lintWarnings -WarningAction SilentlyContinue
    }
    catch {
        if ($_.Exception.Message -notmatch 'PSScriptAnalyzer reported 0 error\(s\) and 1 warning\(s\)' -or
            @($lintWarnings | Where-Object { $_.Message -match $Rule }).Count -ne 1) {
            throw
        }
        return
    }
    throw "Expected lint failure for $Rule."
}

try {
    $assetRoot = Join-Path $fixtureRoot '.apm\skills\example\scripts'
    $ciRoot = Join-Path $fixtureRoot '.github\scripts'
    New-Item -ItemType Directory -Path $assetRoot, $ciRoot -Force | Out-Null
    $assetFile = Join-Path $assetRoot 'Asset.ps1'
    $ciFile = Join-Path $ciRoot 'Ci.ps1'
    [System.IO.File]::WriteAllText($assetFile, 'Write-Output "asset"', $encoding)
    [System.IO.File]::WriteAllText($ciFile, 'Write-Output "ci"', $encoding)
    & $validator -RepoRoot $fixtureRoot

    [System.IO.File]::WriteAllText($assetFile, 'Write-Host "asset warning"', $encoding)
    Assert-LintFailure -Rule 'PSAvoidUsingWriteHost'
    [System.IO.File]::WriteAllText($assetFile, 'Write-Output "asset"', $encoding)
    [System.IO.File]::WriteAllText($ciFile, 'Write-Host "ci warning"', $encoding)
    Assert-LintFailure -Rule 'PSAvoidUsingWriteHost'
    [System.IO.File]::WriteAllText($ciFile, 'Write-Output "ci"', $encoding)

    $scopedException = @'
function New-Fixture {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pure in-memory test fixture.')]
    param()
    return [pscustomobject]@{ Name = 'fixture' }
}
'@
    [System.IO.File]::WriteAllText($assetFile, $scopedException, $encoding)
    & $validator -RepoRoot $fixtureRoot
    [System.IO.File]::WriteAllText($assetFile, $scopedException + "`nWrite-Host 'unsuppressed warning'", $encoding)
    Assert-LintFailure -Rule 'PSAvoidUsingWriteHost'
    Write-Information 'PowerShell lint gate tests passed.' -InformationAction Continue
}
finally {
    if (Test-Path -LiteralPath $fixtureRoot) {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

exit 0
