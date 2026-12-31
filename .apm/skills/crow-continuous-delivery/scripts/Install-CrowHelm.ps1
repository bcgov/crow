[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Destination
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$version = 'v4.3.3'
$checksums = @{
    'windows-amd64' = 'ba71dfd72058f833fdbda342c8679afe934e5685b453c8adb5eea32ed56b8d18'
    'linux-amd64' = '6cdf79e68da335e67f615c89c9ff090ff4733dbfef5ee8fd5f93ffbdd7460656'
    'linux-arm64' = '4df87b2eb63600185b960efb3eb16524e4cc50a0165555943639fae4ca462637'
    'darwin-amd64' = '5507653dc84c6df03802241446486777b421737ea15cf16f5bc59db8b31244fe'
    'darwin-arm64' = 'f9159afca8952e25e7fd4f9b74b07cb402b11a6c38c5366f930cfd2ef27f5462'
}

$platform = if ($PSVersionTable.PSEdition -eq 'Desktop' -or
    [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows)) {
    'windows'
}
elseif ([Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::OSX)) {
    'darwin'
}
elseif ([Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Linux)) {
    'linux'
}
else {
    throw 'Unsupported Helm validator operating system.'
}
$architecture = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$architecture = switch ($architecture) {
    'x64' { 'amd64' }
    'arm64' { 'arm64' }
    default { throw "Unsupported Helm validator architecture: $architecture" }
}
$target = "$platform-$architecture"
if (-not $checksums.ContainsKey($target)) {
    throw "No reviewed Helm checksum for $target."
}
$directory = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $directory) {
    throw 'Helm installation requires a new, explicitly selected destination.'
}
$extension = if ($platform -eq 'windows') { 'zip' } else { 'tar.gz' }
$archiveName = "helm-$version-$target.$extension"
$archive = Join-Path $directory $archiveName
New-Item -ItemType Directory -Path $directory | Out-Null
try {
    Invoke-WebRequest -UseBasicParsing -Uri "https://get.helm.sh/$archiveName" -OutFile $archive -TimeoutSec 60
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $checksums[$target]) {
        throw 'Downloaded Helm archive does not match the reviewed checksum.'
    }
    if ($platform -eq 'windows') {
        Expand-Archive -LiteralPath $archive -DestinationPath $directory
    }
    else {
        $tar = Get-Command tar -CommandType Application -ErrorAction Stop | Select-Object -First 1
        & $tar.Source -xzf $archive -C $directory
        if ($LASTEXITCODE -ne 0) { throw 'Helm archive extraction failed.' }
    }
    $executableName = if ($platform -eq 'windows') { 'helm.exe' } else { 'helm' }
    $executable = Join-Path (Join-Path $directory $target) $executableName
    $actualVersion = & $executable version --short
    if ($LASTEXITCODE -ne 0 -or $actualVersion -notmatch ('^' + [regex]::Escape($version) + '\+')) {
        throw 'Installed Helm validator version could not be verified.'
    }
    Write-Information "Installed fixture validator $actualVersion; target-controller compatibility is not established." -InformationAction Continue
    Write-Output $executable
}
finally {
    if (Test-Path -LiteralPath $archive -PathType Leaf) {
        Remove-Item -LiteralPath $archive -Force
    }
}
