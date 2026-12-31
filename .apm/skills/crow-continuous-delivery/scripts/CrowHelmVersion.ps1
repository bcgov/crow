function Confirm-CrowHelmVersion {
    [CmdletBinding()]
    param(
        [AllowNull()]
        [AllowEmptyCollection()]
        [string[]]$VersionOutput
    )

    if ($null -eq $VersionOutput -or $VersionOutput.Count -ne 1 -or
        [string]::IsNullOrEmpty($VersionOutput[0])) {
        throw 'Crow Helm compatibility: Supply exactly one nonempty stdout line from helm version --short.'
    }

    $pattern = '\Av(?<major>0|[1-9][0-9]*)\.(?<minor>0|[1-9][0-9]*)\.(?<patch>0|[1-9][0-9]*)' +
        '(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\z'
    $versionMatch = [regex]::Match($VersionOutput[0], $pattern)
    if (-not $versionMatch.Success) {
        throw 'Crow Helm compatibility: Expected a stable version such as v4.3.3 with optional SemVer build metadata; prereleases and malformed output are not supported.'
    }

    $major = $versionMatch.Groups['major'].Value
    if ($major -cne '4') {
        throw 'Crow Helm compatibility: Only stable Helm 4.x >= 4.3.3 is supported. Ask Crow maintainers to re-review support before using another major; no automatic installation or downgrade is performed.'
    }

    $minor = $versionMatch.Groups['minor'].Value
    $patch = $versionMatch.Groups['patch'].Value
    # No leading zeros are allowed, so multi-digit components exceed the
    # single-digit floor. Equal-length ordinal comparison avoids integer overflow.
    $minorBelowFloor = $minor.Length -eq 1 -and [string]::CompareOrdinal($minor, '3') -lt 0
    $patchBelowFloor = $patch.Length -eq 1 -and [string]::CompareOrdinal($patch, '3') -lt 0
    if ($minorBelowFloor -or ($minor -ceq '3' -and $patchBelowFloor)) {
        throw 'Crow Helm compatibility: Stable Helm 4.x >= 4.3.3 is required. Select a compatible installed CLI; tool acquisition is separate.'
    }

    return "4.$minor.$patch"
}
