[CmdletBinding()]
param(
    [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
    [switch]$ListOnly
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $RepoRoot).Path
$legacyTestNames = @('Test-CrowReleaseGuards.ps1', 'Test-CrowTestingTemplateSync.ps1')
$testFiles = @(
    foreach ($relativeRoot in @('.apm\skills', '.github\tests')) {
        $testRoot = Join-Path $root $relativeRoot
        if (Test-Path -LiteralPath $testRoot -PathType Container) {
            Get-ChildItem -LiteralPath $testRoot -File -Recurse -Force |
                Where-Object { $_.Name -like '*.Tests.ps1' -or $_.Name -in $legacyTestNames }
        }
    }
) | Sort-Object -Property FullName
$testFiles = @($testFiles)
if ($testFiles.Count -eq 0) {
    throw "No PowerShell test suites were discovered under $root."
}
if ($ListOnly) {
    $testFiles.FullName
    return
}

$powerShellExecutable = (Get-Process -Id $PID).Path
$failures = [System.Collections.Generic.List[string]]::new()
foreach ($testFile in $testFiles) {
    Write-Information "Running $($testFile.FullName)" -InformationAction Continue
    # Suites use exit and sometimes global mocks, so each needs its own process.
    & $powerShellExecutable -NoLogo -NoProfile -NonInteractive -File $testFile.FullName
    if ($LASTEXITCODE -ne 0) {
        $failures.Add("$($testFile.FullName) (exit $LASTEXITCODE)")
    }
}
if ($failures.Count -gt 0) {
    throw "$($failures.Count) PowerShell test suite(s) failed:`n$($failures -join [Environment]::NewLine)"
}
Write-Information "All $($testFiles.Count) discovered PowerShell test suites passed." -InformationAction Continue
