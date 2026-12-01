[CmdletBinding()]
param(
    [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
Import-Module PSScriptAnalyzer -RequiredVersion 1.25.0 -ErrorAction Stop
$root = (Resolve-Path -LiteralPath $RepoRoot).Path
$assetDiagnostics = @(
    Invoke-ScriptAnalyzer -Path (Join-Path $root '.apm') -Recurse -Severity Error, Warning
)
$ciDiagnostics = @(
    Invoke-ScriptAnalyzer -Path (Join-Path $root '.github') -Recurse -Severity Error, Warning
)
$diagnostics = $assetDiagnostics + $ciDiagnostics
foreach ($diagnostic in $diagnostics) {
    $message = '{0}:{1}: {2}: {3}' -f $diagnostic.ScriptPath, $diagnostic.Line,
        $diagnostic.RuleName, $diagnostic.Message
    if ($diagnostic.Severity -eq 'Error') {
        Write-Output $message
    }
    else {
        Write-Warning $message
    }
}
$errors = @($diagnostics | Where-Object { $_.Severity -eq 'Error' })
$ciWarnings = @($ciDiagnostics | Where-Object { $_.Severity -eq 'Warning' })
if ($errors.Count -gt 0 -or $ciWarnings.Count -gt 0) {
    throw "PSScriptAnalyzer reported $($errors.Count) error(s) and $($ciWarnings.Count) CI tooling warning(s)."
}
Write-Information "PSScriptAnalyzer passed; $($diagnostics.Count) warning(s) reported." -InformationAction Continue
