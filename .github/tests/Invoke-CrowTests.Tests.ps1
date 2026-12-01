[CmdletBinding()]
param()

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot '..\scripts\Invoke-CrowTests.ps1'
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) "crow-test-discovery-$([guid]::NewGuid())"
$encoding = [System.Text.UTF8Encoding]::new($false)

function Assert-ThrowsLike {
    param([scriptblock]$Action, [string]$Pattern)

    try {
        & $Action
    }
    catch {
        if ($_.Exception.Message -match $Pattern) {
            return
        }
        throw
    }
    throw "Expected failure matching '$Pattern'."
}

try {
    $skillRoot = Join-Path $tempRoot '.apm\skills\example\scripts'
    $ciRoot = Join-Path $tempRoot '.github\tests'
    New-Item -ItemType Directory -Path $skillRoot, $ciRoot -Force | Out-Null
    foreach ($name in @('Nested.Tests.ps1', 'Test-CrowReleaseGuards.ps1', 'Test-CrowTestingTemplateSync.ps1')) {
        [System.IO.File]::WriteAllText(
            (Join-Path $skillRoot $name),
            '[System.IO.File]::WriteAllText("$PSCommandPath.ran", "passed"); exit 0',
            $encoding)
    }
    $ciTest = Join-Path $ciRoot 'Ci.Tests.ps1'
    [System.IO.File]::WriteAllText(
        $ciTest, '[System.IO.File]::WriteAllText("$PSCommandPath.ran", "passed"); exit 0', $encoding)
    [System.IO.File]::WriteAllText(
        (Join-Path $skillRoot 'NotATest.ps1'), 'throw "Non-test script was executed."', $encoding)

    $discovered = @(& $runner -RepoRoot $tempRoot -ListOnly)
    if ($discovered.Count -ne 4 -or $discovered -notcontains $ciTest) {
        throw 'Discovery omitted nested, CI-only, or legacy suites.'
    }
    if (@(Get-ChildItem -LiteralPath $tempRoot -Filter '*.ran' -Recurse -Force).Count -ne 0) {
        throw 'Listing tests executed a suite.'
    }
    & $runner -RepoRoot $tempRoot
    foreach ($path in $discovered) {
        if (-not (Test-Path -LiteralPath "$path.ran" -PathType Leaf)) {
            throw "Suite was not executed: $path"
        }
    }

    [System.IO.File]::WriteAllText((Join-Path $skillRoot 'A-Failing.Tests.ps1'), 'exit 7', $encoding)
    Remove-Item -LiteralPath "$ciTest.ran"
    Assert-ThrowsLike { & $runner -RepoRoot $tempRoot } 'A-Failing\.Tests\.ps1 \(exit 7\)'
    if (-not (Test-Path -LiteralPath "$ciTest.ran" -PathType Leaf)) {
        throw 'A failed suite prevented later suites from running.'
    }

    [System.IO.File]::WriteAllText(
        (Join-Path $skillRoot 'A-Failing.Tests.ps1'), 'throw "Fixture failure."', $encoding)
    Assert-ThrowsLike { & $runner -RepoRoot $tempRoot } 'A-Failing\.Tests\.ps1 \(exit 1\)'

    $emptyRoot = Join-Path $tempRoot 'empty'
    New-Item -ItemType Directory -Path $emptyRoot | Out-Null
    Assert-ThrowsLike { & $runner -RepoRoot $emptyRoot } 'No PowerShell test suites were discovered'
    Write-Information 'PowerShell test discovery tests passed.' -InformationAction Continue
}
finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}

exit 0
