[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'CrowHelmVersion.ps1')

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

function Assert-AcceptedVersion {
    param([string]$Version, [string]$Expected)
    $actual = @(Confirm-CrowHelmVersion -VersionOutput @($Version))
    Assert-True ($actual.Count -eq 1 -and $actual[0] -ceq $Expected) "Unexpected normalized Helm version for $Version."
}

function Assert-RejectedVersion {
    param([scriptblock]$Action, [string]$MessageFragment)
    $failure = $null
    try { $null = & $Action } catch { $failure = $_.Exception.Message }
    Assert-True ($null -ne $failure) 'Invalid Helm version unexpectedly accepted.'
    Assert-True ($failure.StartsWith('Crow Helm compatibility:', [StringComparison]::Ordinal)) "Missing compatibility error prefix: $failure"
    Assert-True ($failure.Contains($MessageFragment)) "Unexpected compatibility diagnostic: $failure"
}

Assert-AcceptedVersion 'v4.3.3' '4.3.3'
Assert-AcceptedVersion 'v4.3.3+gabc' '4.3.3'
Assert-AcceptedVersion 'v4.3.3+build.007-abc.0' '4.3.3'

# Future versions below are synthetic compatibility-policy fixtures, not releases
# asserted to exist or executables exercised by this suite.
Assert-AcceptedVersion 'v4.3.10' '4.3.10'
Assert-AcceptedVersion 'v4.3.10+gsynthetic' '4.3.10'
Assert-AcceptedVersion 'v4.4.0' '4.4.0'
Assert-AcceptedVersion 'v4.10.0' '4.10.0'
Assert-AcceptedVersion 'v4.18446744073709551616.0' '4.18446744073709551616.0'
Assert-AcceptedVersion 'v4.3.18446744073709551616' '4.3.18446744073709551616'

foreach ($version in @('v4.0.0', 'v4.2.99', 'v4.3.0', 'v4.3.1', 'v4.3.2')) {
    Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @($version) } '>= 4.3.3'
}
foreach ($version in @('v3.22.2', 'v5.0.0', 'v18446744073709551616.0.0')) {
    Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @($version) } 're-review'
}
foreach ($version in @('v4.4.0-rc.1', 'v4.3.3-rc.1+build')) {
    Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @($version) } 'prereleases'
}

foreach ($version in @(
    '4.3.3', 'V4.3.3', 'v04.3.3', 'v4.03.3', 'v4.3.03',
    'v4.3', 'v4.3.3.0', 'v4.-1.3', 'v4.3.-1',
    'v4.3.3+', 'v4.3.3+build..one', 'v4.3.3+.build',
    'v4.3.3+build.', 'v4.3.3+build_1',
    ' v4.3.3', 'v4.3.3 ', "`tv4.3.3", 'helm version v4.3.3',
    "v4.3.3`n", "v4.3.3`r`n", "v4.3.3`nwarning"
)) {
    Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @($version) } 'malformed'
}

Assert-RejectedVersion { Confirm-CrowHelmVersion } 'exactly one'
Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput $null } 'exactly one'
Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @() } 'exactly one'
Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @('') } 'exactly one'
Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @($null) } 'exactly one'
Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @('v4.3.3', 'v4.3.3') } 'exactly one'
Assert-RejectedVersion { Confirm-CrowHelmVersion -VersionOutput @('v4.3.3', '') } 'exactly one'

Write-Output 'Helm stable-4.x floor, normalization and rejection assertions passed; future versions are synthetic. No tools acquired or executed.'
exit 0
