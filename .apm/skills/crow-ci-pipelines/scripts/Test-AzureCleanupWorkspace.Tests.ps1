[CmdletBinding()]
param()

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'
$templatePath = Join-Path $PSScriptRoot '..\templates\azure-cleanup-workspace.yml'
$lines = @(Get-Content -LiteralPath $templatePath)
$template = $lines -join "`n"
if ($template -notmatch '(?m)^  condition: always\(\)$') {
    throw 'Cleanup template must run after unsuccessful jobs.'
}
if ($template -notmatch '(?m)^- name: usePowerShell7\n  type: boolean\n  default: false$' -or
    $template -notmatch '(?m)^  inputs:\n    targetType: inline\n    pwsh: \$\{\{ parameters\.usePowerShell7 \}\}$') {
    throw 'Cleanup runtime parameter must default to Windows PowerShell and control the task input.'
}
$start = [array]::IndexOf($lines, '    script: |')
if ($start -lt 0) {
    throw 'Inline cleanup script not found.'
}
$scriptLines = @($lines[($start + 1)..($lines.Count - 1)] | ForEach-Object {
    if ($_ -ne '' -and -not $_.StartsWith('      ')) {
        throw 'Unexpected inline script indentation.'
    }
    if ($_ -eq '') { '' } else { $_.Substring(6) }
})
$cleanupScript = [scriptblock]::Create(($scriptLines -join "`n"))
Write-Output 'Passed: template has an always condition and valid PowerShell syntax.'

if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) {
    $testRoot = Join-Path ([IO.Path]::GetTempPath()) ("crow-ci-cleanup-" + [guid]::NewGuid().ToString('N'))
    $workFolder = Join-Path $testRoot 'work'
    $workspace = Join-Path $workFolder '123'
    $agentHome = Join-Path $testRoot 'home'
    $temp = Join-Path $testRoot 'temp'
    $outside = Join-Path $testRoot 'outside'
    $source = Join-Path $workspace 's'
    $names = @('CLEANUP_WORKSPACE', 'CLEANUP_BUILD_DIRECTORY', 'CLEANUP_WORK_FOLDER', 'CLEANUP_AGENT_HOME', 'CLEANUP_AGENT_TEMP')
    $previous = @{}
    foreach ($name in $names) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    }
    $link = $null

    function Initialize-CleanupPath {
        $env:CLEANUP_WORKSPACE = $workspace
        $env:CLEANUP_BUILD_DIRECTORY = $workspace
        $env:CLEANUP_WORK_FOLDER = $workFolder
        $env:CLEANUP_AGENT_HOME = $agentHome
        $env:CLEANUP_AGENT_TEMP = $temp
    }

    function Invoke-TestCleanup {
        return (& $cleanupScript 6>&1 | Out-String)
    }

    function Assert-True([bool]$condition, [string]$message) {
        if (-not $condition) { throw $message }
    }

    try {
        foreach ($path in @($source, $agentHome, $temp, $outside)) {
            New-Item -ItemType Directory -Path $path -Force | Out-Null
        }
        $marker = Join-Path $outside 'keep.txt'
        Set-Content -LiteralPath $marker -Value 'outside'
        Set-Content -LiteralPath (Join-Path $workspace 'ordinary.txt') -Value 'remove'
        $hidden = Join-Path $workspace 'hidden.txt'
        Set-Content -LiteralPath $hidden -Value 'remove'
        (Get-Item -LiteralPath $hidden -Force).Attributes = [IO.FileAttributes]::Hidden
        Set-Content -LiteralPath (Join-Path $source 'tracked.txt') -Value 'remove'
        & git -C $source init -q
        if ($LASTEXITCODE -ne 0) { throw 'Fixture git init failed.' }
        & git -C $source config --local http.https://example.invalid/.extraheader 'test'
        if ($LASTEXITCODE -ne 0) { throw 'Fixture git config failed.' }
        $link = Join-Path $workspace 'outside-link'
        try {
            New-Item -ItemType Junction -Path $link -Target $outside -ErrorAction Stop | Out-Null
        } catch {
            $link = $null
            Write-Output 'Skipped junction fixture: creation is not supported.'
        }

        Initialize-CleanupPath
        $output = Invoke-TestCleanup
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $workspace 'ordinary.txt'))) 'Ordinary file remains.'
        Assert-True (-not (Test-Path -LiteralPath $hidden)) 'Hidden file remains.'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $source 'tracked.txt'))) 'Checkout content remains.'
        Assert-True (Test-Path -LiteralPath (Join-Path $source '.git\config')) 'Git metadata was removed.'
        Assert-True (Test-Path -LiteralPath $marker) 'Outside content was removed.'
        if ($null -ne $link) {
            Assert-True (Test-Path -LiteralPath $link) 'Junction was not skipped.'
            Assert-True ($output -match 'Skipped a reparse point') 'Junction warning is missing.'
            [IO.Directory]::Delete($link)
            $link = $null
        }
        & git -C $source config --local --unset-all http.https://example.invalid/.extraheader
        if ($LASTEXITCODE -ne 0) { throw 'Simulated Git post-job credential cleanup failed.' }
        Write-Output 'Passed: cleanup preserves Git metadata for simulated post-job credential removal.'

        $noCheckout = Join-Path $workFolder '124'
        New-Item -ItemType Directory -Path $noCheckout | Out-Null
        $download = Join-Path $noCheckout 'download.txt'
        Set-Content -LiteralPath $download -Value 'remove'
        Initialize-CleanupPath
        $env:CLEANUP_WORKSPACE = $noCheckout
        $env:CLEANUP_BUILD_DIRECTORY = $noCheckout
        $output = Invoke-TestCleanup
        Assert-True (-not (Test-Path -LiteralPath $download)) 'Checkout-free download remains.'
        Assert-True (Test-Path -LiteralPath $noCheckout) 'Checkout-free workspace was removed.'
        Write-Output 'Passed: checkout-free workspace.'

        $sentinel = Join-Path $workspace 'sentinel.txt'
        Set-Content -LiteralPath $sentinel -Value 'keep'
        foreach ($invalid in @('', '$(Pipeline.Workspace)', [IO.Path]::GetPathRoot($workspace), $outside, (Join-Path $workFolder '999'))) {
            Initialize-CleanupPath
            $env:CLEANUP_WORKSPACE = $invalid
            $output = Invoke-TestCleanup
            Assert-True ($output -match 'type=warning') "Missing warning for invalid workspace: $invalid"
            Assert-True (Test-Path -LiteralPath $sentinel) 'Invalid workspace removed fixture data.'
            Assert-True (Test-Path -LiteralPath $marker) 'Invalid workspace removed outside data.'
        }
        Initialize-CleanupPath
        $env:CLEANUP_WORKSPACE = Join-Path $workFolder '999'
        $env:CLEANUP_BUILD_DIRECTORY = $env:CLEANUP_WORKSPACE
        $output = Invoke-TestCleanup
        Assert-True ($output -match 'type=warning') 'Missing workspace warning is missing.'
        Assert-True (Test-Path -LiteralPath $sentinel) 'Missing workspace removed fixture data.'
        Initialize-CleanupPath
        $env:CLEANUP_AGENT_TEMP = Join-Path $workspace 'protected'
        $output = Invoke-TestCleanup
        Assert-True ($output -match 'type=warning') 'Protected path warning is missing.'
        Assert-True (Test-Path -LiteralPath $sentinel) 'Protected path did not block cleanup.'
        Write-Output 'Passed: missing, unresolved, root, outside and protected paths.'

        $link = Join-Path $testRoot 'work-link'
        try {
            New-Item -ItemType Junction -Path $link -Target $workFolder -ErrorAction Stop | Out-Null
        } catch {
            $link = $null
            Write-Output 'Skipped ancestor junction fixture: creation is not supported.'
        }
        if ($null -ne $link) {
            Initialize-CleanupPath
            $env:CLEANUP_WORKSPACE = Join-Path $link '123'
            $env:CLEANUP_BUILD_DIRECTORY = $env:CLEANUP_WORKSPACE
            $env:CLEANUP_WORK_FOLDER = $link
            $output = Invoke-TestCleanup
            Assert-True ($output -match 'reparse point') 'Ancestor junction warning is missing.'
            Assert-True (Test-Path -LiteralPath $sentinel) 'Ancestor junction allowed cleanup.'
            [IO.Directory]::Delete($link)
            $link = $null
            Write-Output 'Passed: ancestor junction blocks cleanup.'
        }

        Initialize-CleanupPath
        $blocked = Join-Path $workspace 'blocked.txt'
        Set-Content -LiteralPath $blocked -Value 'blocked'
        $lockedFile = [IO.File]::Open($blocked, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        try {
            $output = Invoke-TestCleanup
        } finally {
            $lockedFile.Dispose()
        }
        Assert-True (($output -match 'type=warning') -and ($output -match 'Could not clean')) 'Removal failure warning is missing.'
        Assert-True (Test-Path -LiteralPath $blocked) 'Locked file was removed.'
        Assert-True (-not (Test-Path -LiteralPath $sentinel)) 'Cleanup stopped after a removal failure.'
        Assert-True (Test-Path -LiteralPath $marker) 'Removal failure affected outside data.'
        Write-Output 'Passed: removal failure warns and cleanup continues.'
    } finally {
        foreach ($name in $names) {
            [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
        }
        if ($null -ne $link -and (Test-Path -LiteralPath $link)) {
            [IO.Directory]::Delete($link)
        }
        if ((Test-Path -LiteralPath $testRoot) -and
            [IO.Path]::GetFileName($testRoot) -match '^crow-ci-cleanup-[0-9a-f]{32}$') {
            Microsoft.PowerShell.Management\Remove-Item -LiteralPath $testRoot -Recurse -Force
        }
    }
} else {
    Write-Output 'Skipped Windows-only workspace fixtures.'
}

exit 0
