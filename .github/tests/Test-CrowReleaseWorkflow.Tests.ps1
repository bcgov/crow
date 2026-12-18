[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$workflow = Get-Content -LiteralPath (Join-Path $root '.github\workflows\crow-release-draft.yml') -Raw
$fixture = Join-Path $root "build\release-source-tests-$([guid]::NewGuid())"
$sha = 'a' * 40
$otherSha = 'b' * 40
$repository = 'example/crow'

function Get-WorkflowScript {
    param([string]$Pattern)

    $match = [regex]::Match($workflow, $Pattern + '\r?\n(?<body>(?:          [^\r\n]*(?:\r?\n|$))+)')
    if (-not $match.Success) {
        throw "Workflow script not found: $Pattern"
    }
    return [scriptblock]::Create(($match.Groups['body'].Value -replace '(?m)^          ', ''))
}

$sourceGuard = Get-WorkflowScript 'run: &authorize_release_source \|'
$checkoutGuard = Get-WorkflowScript 'run: &verify_release_checkout \|'
$protectionGuard = Get-WorkflowScript 'name: Require release environment protection before candidate code[\s\S]*?run: \|'

function Assert-Rejected {
    param([scriptblock]$Action, [string]$Pattern, [string]$Scenario)

    try {
        & $Action
    }
    catch {
        if ($_.Exception.Message -match $Pattern) {
            Write-Information "Passed: $Scenario" -InformationAction Continue
            return
        }
        throw "$Scenario failed unexpectedly: $($_.Exception.Message)"
    }
    throw "$Scenario did not fail closed."
}

function Reset-Fixture {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Only resets isolated synthetic test state.')]
    param()

    $script:validation = @{
        id = 42; event = 'push'; status = 'completed'; conclusion = 'success'
        head_branch = 'main'; head_sha = $sha; path = '.github/workflows/crow-assets.yml'
        repository = @{ full_name = $repository }; head_repository = @{ full_name = $repository }
    }
    $script:mainSha = $sha
    $script:checkoutSha = $sha
    $script:checkoutExitCode = 0
    $script:environmentResponse = @{
        protection_rules = @(@{
            type = 'required_reviewers'; prevent_self_review = $false
            reviewers = @(@{ type = 'User'; reviewer = @{ login = 'release-owner' } })
        })
    }
    $script:apiFailure = $false
    $script:codeownersText = "* @release-owner @second-owner # @not-an-owner`n"
    $env:GITHUB_EVENT_NAME = 'workflow_run'
    $env:GITHUB_REF = 'refs/heads/main'
    $env:GITHUB_WORKFLOW_REF = "$repository/.github/workflows/crow-release-draft.yml@refs/heads/main"
    $env:GITHUB_SHA = $sha
    $env:GITHUB_JOB = 'check_release_changes'
    $env:PREPARED_COMMIT_SHA = $null
    $env:APPROVED_COMMIT_SHA = $sha
    $env:AUTHORIZED_COMMIT_SHA = $sha
    Save-Event
}

function Save-Event {
    @{ workflow_run = $script:validation } | ConvertTo-Json -Depth 10 |
        Set-Content -LiteralPath $env:GITHUB_EVENT_PATH -Encoding UTF8
}

function Invoke-RestMethod {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidOverwritingBuiltInCmdlets', '', Justification = 'Scoped HTTP fake prevents network calls in workflow tests.')]
    param([string]$Uri, [System.Collections.IDictionary]$Headers)

    if ($Headers.Authorization -cne 'Bearer fixture-token') {
        throw 'Unexpected authorization header.'
    }
    if ($script:apiFailure) {
        throw 'API unavailable'
    }
    switch -Regex ($Uri) {
        '/git/ref/heads/main$' { return @{ object = @{ sha = $script:mainSha } } }
        '/actions/runs/42$' { return $script:validation }
        '/actions/workflows/crow-assets\.yml/runs\?' { return @{ workflow_runs = @($script:validation) } }
        '/environments/release$' { return $script:environmentResponse }
        '/contents/\.github/CODEOWNERS\?ref=' {
            return @{ content = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($script:codeownersText)) }
        }
        default { throw "Unexpected API request: $Uri" }
    }
}

function git {
    if (($args -join ' ') -cne 'rev-parse --verify HEAD') {
        throw "Unexpected Git arguments: $args"
    }
    $global:LASTEXITCODE = $script:checkoutExitCode
    return $script:checkoutSha
}

$environmentNames = @(
    'GITHUB_EVENT_PATH', 'GITHUB_OUTPUT', 'GITHUB_REPOSITORY', 'GITHUB_API_URL', 'GH_TOKEN',
    'GITHUB_EVENT_NAME', 'GITHUB_REF', 'GITHUB_WORKFLOW_REF', 'GITHUB_SHA',
    'GITHUB_JOB', 'PREPARED_COMMIT_SHA', 'APPROVED_COMMIT_SHA', 'AUTHORIZED_COMMIT_SHA'
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
    $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name)
}

try {
    New-Item -ItemType Directory -Path $fixture -Force | Out-Null
    $env:GITHUB_EVENT_PATH = Join-Path $fixture 'event.json'
    $env:GITHUB_OUTPUT = Join-Path $fixture 'output.txt'
    $env:GITHUB_REPOSITORY = $repository
    $env:GITHUB_API_URL = 'https://api.example.invalid'
    $env:GH_TOKEN = 'fixture-token'

    $jobs = [regex]::Split($workflow, '(?m)^  (?=check_release_changes:|prepare:|draft:)') | Select-Object -Skip 1
    if (@($jobs).Count -ne 3) { throw 'Expected all three release jobs.' }
    foreach ($job in $jobs) {
        $authorization = $job.IndexOf('name: Authorize release source before checkout', [StringComparison]::Ordinal)
        $checkout = $job.IndexOf('uses: actions/checkout@', [StringComparison]::Ordinal)
        if ($authorization -lt 0 -or $checkout -lt $authorization) {
            throw 'Every job must authorize independently before checking out candidate code.'
        }
        if ($job -notmatch 'ref: refs/heads/main\r?\n' -or
            $job -notmatch 'persist-credentials: false\r?\n\r?\n      - name: Verify checked-out release commit') {
            throw 'Every job must check out a fixed trusted main ref and immediately verify the authorized SHA.'
        }
    }
    if (([regex]::Matches($workflow, 'run: \*verify_release_checkout')).Count -ne 2 -or
        ([regex]::Matches($workflow, 'AUTHORIZED_COMMIT_SHA: \$\{\{ steps.source.outputs.commit_sha \}\}')).Count -ne 3) {
        throw 'Every job must bind its checked-out HEAD to its independently authorized SHA.'
    }
    if (([regex]::Matches($workflow, 'run: \*authorize_release_source')).Count -ne 2 -or
        $workflow -notmatch 'PREPARED_COMMIT_SHA: \$\{\{ needs.prepare.outputs.commit_sha \}\}' -or
        $workflow -notmatch 'PREPARED_COMMIT_SHA: \$\{\{ needs.check_release_changes.outputs.commit_sha \}\}') {
        throw 'Preparation and protected drafting must reuse authorization and bind their input SHA.'
    }
    $draftJob = $jobs[-1]
    if ($draftJob.IndexOf('name: Require release environment protection', [StringComparison]::Ordinal) -gt
        $draftJob.IndexOf('uses: actions/checkout@', [StringComparison]::Ordinal)) {
        throw 'Protection checks must precede candidate code.'
    }

    Reset-Fixture
    & $sourceGuard
    if ((Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw).Trim() -cne "commit_sha=$sha") {
        throw 'Authorized push did not emit the exact immutable SHA.'
    }
    Write-Information 'Passed: successful same-repository main push' -InformationAction Continue

    & $checkoutGuard
    Write-Information 'Passed: trusted main checkout matches the exact authorized SHA' -InformationAction Continue
    $script:checkoutSha = $otherSha
    Assert-Rejected { & $checkoutGuard } 'Checked-out main does not match' 'Rejects main advancing between authorization and checkout'
    Reset-Fixture
    $script:checkoutExitCode = 128
    Assert-Rejected { & $checkoutGuard } 'Could not resolve' 'Rejects failed checkout SHA resolution'

    foreach ($mutation in @('fork', 'pull_request', 'sha', 'branch', 'workflow')) {
        Reset-Fixture
        switch ($mutation) {
            'fork' { $script:validation.head_repository.full_name = 'fork/crow' }
            'pull_request' { $script:validation.event = 'pull_request' }
            'sha' { $script:validation.head_sha = $otherSha }
            'branch' { $script:validation.head_branch = 'feature' }
            'workflow' { $script:validation.path = '.github/workflows/other.yml' }
        }
        Save-Event
        Assert-Rejected { & $sourceGuard } 'same-repository main push|main has advanced|No successful' "Rejects $mutation validation metadata"
    }
    Reset-Fixture
    $env:PREPARED_COMMIT_SHA = $otherSha
    Assert-Rejected { & $sourceGuard } 'Prepared candidate SHA' 'Rejects downstream candidate SHA substitution'
    Reset-Fixture
    $env:GITHUB_JOB = 'draft'
    Assert-Rejected { & $sourceGuard } 'Prepared candidate SHA' 'Rejects a missing protected-job candidate SHA'
    $env:PREPARED_COMMIT_SHA = $sha
    & $sourceGuard
    Write-Information 'Passed: protected job independently authorizes its exact prepared SHA' -InformationAction Continue
    Reset-Fixture
    $script:mainSha = $otherSha
    Assert-Rejected { & $sourceGuard } 'main has advanced' 'Fails explicitly when main advances while awaiting approval'

    Reset-Fixture
    $env:GITHUB_EVENT_NAME = 'workflow_dispatch'
    & $sourceGuard
    Write-Information 'Passed: main dispatch with successful exact-SHA push validation' -InformationAction Continue
    $env:GITHUB_REF = 'refs/heads/feature'
    Assert-Rejected { & $sourceGuard } 'refs/heads/main' 'Rejects non-main manual dispatch'
    Reset-Fixture
    $env:GITHUB_EVENT_NAME = 'workflow_dispatch'
    $script:validation.head_sha = $otherSha
    Assert-Rejected { & $sourceGuard } 'No successful' 'Rejects dispatch without validation of the exact SHA'
    Reset-Fixture
    $env:GITHUB_WORKFLOW_REF = "$repository/.github/workflows/crow-release-draft.yml@refs/heads/feature"
    Assert-Rejected { & $sourceGuard } 'refs/heads/main' 'Rejects non-main workflow source'
    Reset-Fixture
    $script:apiFailure = $true
    Assert-Rejected { & $sourceGuard } 'API unavailable' 'Rejects unavailable provenance evidence'

    Reset-Fixture
    & $protectionGuard
    Write-Information 'Passed: required current CODEOWNER protection' -InformationAction Continue
    foreach ($mutation in @('missing', 'self-review', 'outsider', 'comment-owner', 'empty')) {
        Reset-Fixture
        switch ($mutation) {
            'missing' { $script:environmentResponse.protection_rules = @() }
            'self-review' { $script:environmentResponse.protection_rules[0].prevent_self_review = $true }
            'outsider' { $script:environmentResponse.protection_rules[0].reviewers[0].reviewer.login = 'outsider' }
            'comment-owner' { $script:environmentResponse.protection_rules[0].reviewers[0].reviewer.login = 'not-an-owner' }
            'empty' { $script:environmentResponse.protection_rules[0].reviewers = @() }
        }
        Assert-Rejected { & $protectionGuard } 'release requires|Every required' "Rejects $mutation environment protection"
    }
    Reset-Fixture
    $script:apiFailure = $true
    Assert-Rejected { & $protectionGuard } 'API unavailable' 'Rejects unreadable release protection'
}
finally {
    foreach ($name in $environmentNames) {
        [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name])
    }
    if (Test-Path -LiteralPath $fixture) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}

exit 0
