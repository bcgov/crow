[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$validatorPath = Join-Path $PSScriptRoot 'Test-DataChangeHandoff.ps1'
$templatePath = Join-Path (Split-Path $PSScriptRoot -Parent) 'resources/data-change-handoff-template.json'
$powerShellPath = (Get-Process -Id $PID).Path
$utf8 = [System.Text.UTF8Encoding]::new($false)
$fixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) (
    'crow-data-change-handoff-' + [guid]::NewGuid().ToString('N'))
$revision = '0123456789abcdef0123456789abcdef01234567'

function New-Handoff {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Pure in-memory factory or text transformation; does not change external state.')]
    param([string]$Status = 'draft')

    $handoff = [ordered]@{
        schemaVersion = '1.0'
        producer = 'crow-legacy-modernization'
        consumer = 'crow-data-architecture'
        generatedAt = '2025-01-15T10:30:00Z'
        sourceRevision = $revision
        status = $Status
        scope = [ordered]@{ application = 'Synthetic permits'; modernizationPlan = 'docs/modernization/plan.md' }
        requestedWork = 'data-change-design'
        necessity = [ordered]@{ summary = 'The replacement needs a new status value.'; confidence = 'Verified'; evidenceRefs = @('EV-001') }
        affectedObjects = @([ordered]@{ id = 'DO-001'; type = 'Table'; name = 'PERMIT'; change = 'Widen STATUS_CODE.'; confidence = 'Inferred'; evidenceRefs = @('EV-001') })
        legacyCompatibility = [ordered]@{ summary = 'The legacy reader ignores unknown codes.'; confidence = 'Inferred'; evidenceRefs = @() }
        rollback = [ordered]@{ summary = 'Restore the previous width after data review.'; confidence = 'Inferred'; evidenceRefs = @() }
        ownership = [ordered]@{ dataOwner = 'Unknown'; approvals = @() }
        testImplications = @([ordered]@{ id = 'TI-001'; summary = 'Run status scenarios against both versions.'; scenarioRefs = @() })
        artifactPaths = @('docs/modernization/plan.md')
        evidence = @([ordered]@{ id = 'EV-001'; path = 'src/Permit.cs'; startLine = 10; endLine = 12; summary = 'Status mapping.' })
        openItems = @([ordered]@{ id = 'OI-001'; class = 'Blocking'; question = 'Who approves the change?'; affects = @('DO-001') })
        signOff = [ordered]@{ approvedBy = $null; approvedAt = $null }
    }
    if ($Status -eq 'signed-off') {
        $handoff.ownership.dataOwner = 'Synthetic data owner'
        $handoff.ownership.approvals = @([ordered]@{ approver = 'Synthetic data owner'; scope = 'DO-001'; approvedAt = '2025-01-16T09:00:00Z' })
        $handoff.openItems = @([ordered]@{ id = 'OI-001'; class = 'Advisory'; owner = 'Synthetic owner'; impact = 'Reporting lag.'; dueAt = 'Before cutover' })
        $handoff.signOff = [ordered]@{ approvedBy = 'Synthetic approver'; approvedAt = '2025-01-16T09:00:00Z' }
    }
    return $handoff
}

function Invoke-HandoffTest {
    param(
        [string]$Name,
        [string]$Content,
        [int]$ExpectedExit,
        [string]$ExpectedText,
        [string[]]$ExtraArguments = @(),
        [string]$FilePath,
        [string]$RepoRoot = $fixtureRoot
    )

    if (-not $FilePath) {
        $FilePath = Join-Path $fixtureRoot (([guid]::NewGuid().ToString('N')) + '.json')
        [System.IO.File]::WriteAllText($FilePath, $Content, $utf8)
    }
    $arguments = @('-NoProfile', '-File', $validatorPath, '-Path', $FilePath, '-RepoRoot', $RepoRoot) + $ExtraArguments

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = (& $powerShellPath @arguments 2>&1 | Out-String)
        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($exitCode -ne $ExpectedExit) {
        throw "$Name expected exit $ExpectedExit but got $exitCode.`n$output"
    }
    if ($ExpectedText -and -not $output.Contains($ExpectedText)) {
        throw "$Name expected output containing '$ExpectedText'.`n$output"
    }
    Write-Information -InformationAction Continue "Passed: $Name"
}

function ConvertTo-HandoffJson($Handoff) {
    return ($Handoff | ConvertTo-Json -Depth 10)
}

function Invoke-FixtureGit {
    param([string[]]$Arguments)
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = @(& git -C $gitRoot -c user.name=Crow -c user.email=crow@example.invalid -c commit.gpgsign=false @Arguments 2>&1)
        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($exitCode -ne 0) {
        throw "git $($Arguments -join ' ') failed.`n$($output -join "`n")"
    }
    return (@($output | ForEach-Object { "$_" }) | Select-Object -Last 1)
}

function Write-FixtureFile {
    param([string]$RelativePath, [string]$Content)
    $fullPath = Join-Path $gitRoot $RelativePath
    New-Item -ItemType Directory -Path (Split-Path $fullPath -Parent) -Force | Out-Null
    [System.IO.File]::WriteAllText($fullPath, $Content, $utf8)
}

function Save-FixtureCommit {
    param([string]$Message)
    Invoke-FixtureGit @('add', '-A') | Out-Null
    Invoke-FixtureGit @('commit', '-q', '-m', $Message) | Out-Null
    return (Invoke-FixtureGit @('rev-parse', 'HEAD'))
}

function New-FixtureLink {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Private test-fixture helper; unconditional setup or teardown is required for deterministic assertions and cleanup, not a user-facing operation.')]
    param([string]$Link, [string]$Target, [switch]$Directory)
    # Windows creates directory junctions without elevation; file symlinks may need Developer Mode.
    $type = if ($Directory -and $env:OS -eq 'Windows_NT') { 'Junction' } else { 'SymbolicLink' }
    try {
        New-Item -ItemType $type -Path $Link -Target $Target -ErrorAction Stop | Out-Null
        return $true
    }
    catch {
        return $false
    }
}

function Remove-FixtureLink {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Private test-fixture helper; unconditional setup or teardown is required for deterministic assertions and cleanup, not a user-facing operation.')]
    param([string]$Link, [switch]$Directory)
    # Delete only the link so the target is never removed through it.
    if ($Directory) {
        [System.IO.Directory]::Delete($Link)
    }
    else {
        [System.IO.File]::Delete($Link)
    }
}

function Write-GitHandoff {
    param([string]$SourceRevision)
    $handoff = New-Handoff 'signed-off'
    $handoff.sourceRevision = $SourceRevision
    Write-FixtureFile 'docs/modernization/data-change-handoff.json' (ConvertTo-HandoffJson $handoff)
    return (Join-Path $gitRoot 'docs/modernization/data-change-handoff.json')
}

New-Item -ItemType Directory -Path (Join-Path $fixtureRoot 'docs/modernization') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $fixtureRoot 'src') -Force | Out-Null
[System.IO.File]::WriteAllText((Join-Path $fixtureRoot 'docs/modernization/plan.md'), "# Modernization plan`n", $utf8)
[System.IO.File]::WriteAllText((Join-Path $fixtureRoot 'src/Permit.cs'), "// Synthetic evidence`n", $utf8)
try {
    Invoke-HandoffTest 'valid draft passes' (ConvertTo-HandoffJson (New-Handoff)) 0 'status draft, 1 affected object(s)'
    Invoke-HandoffTest 'valid signed-off handoff passes the consumer gate' (ConvertTo-HandoffJson (New-Handoff 'signed-off')) 0 'status signed-off' @('-RequireSignedOff', '-CurrentRevision', $revision)
    Invoke-HandoffTest 'template placeholders fail' '' 1 'generatedAt must be an ISO 8601 UTC timestamp' -FilePath $templatePath
    Invoke-HandoffTest 'draft fails the consumer gate' (ConvertTo-HandoffJson (New-Handoff)) 1 'not signed off' @('-RequireSignedOff')

    foreach ($invalidWork in @(
        'Design the permit status column change.',
        'deployment',
        'DATA-CHANGE-DESIGN',
        ' data-change-design ',
        ('data-change-design' + [char]0xAD),
        ('data-change-design' + [char]0),
        $null,
        $true,
        @('data-change-design'),
        [ordered]@{ kind = 'data-change-design' }
    )) {
        $handoff = New-Handoff
        $handoff.requestedWork = $invalidWork
        Invoke-HandoffTest 'non-enum requested work fails' (ConvertTo-HandoffJson $handoff) 1 "requestedWork must be 'data-change-design'"
    }
    $handoff = New-Handoff
    $handoff.Remove('requestedWork')
    Invoke-HandoffTest 'missing requested work fails' (ConvertTo-HandoffJson $handoff) 1 "requestedWork must be 'data-change-design'"

    $handoff = New-Handoff 'signed-off'
    $handoff.openItems = @([ordered]@{ id = 'OI-001'; class = 'Blocking'; question = 'Open?'; affects = @('DO-001') })
    Invoke-HandoffTest 'signed-off with blocking item fails' (ConvertTo-HandoffJson $handoff) 1 'cannot have Blocking open items'

    $handoff = New-Handoff 'signed-off'
    $handoff.rollback.confidence = 'Unknown'
    Invoke-HandoffTest 'signed-off with unknown rollback fails' (ConvertTo-HandoffJson $handoff) 1 'rollback.confidence cannot be Unknown'

    $handoff = New-Handoff 'signed-off'
    $handoff.ownership.dataOwner = 'Unknown'
    $handoff.signOff.approvedBy = $null
    Invoke-HandoffTest 'signed-off without owner or approver fails' (ConvertTo-HandoffJson $handoff) 1 'signOff.approvedBy is required'

    Invoke-HandoffTest 'stale revision fails' (ConvertTo-HandoffJson (New-Handoff)) 1 'does not match the current revision' @('-CurrentRevision', 'fedcba9876543210')
    Invoke-HandoffTest 'user-accepted revision mismatch passes with a warning' (ConvertTo-HandoffJson (New-Handoff)) 0 'Accepted by the user' @('-CurrentRevision', 'fedcba9876543210', '-AcceptRevisionMismatch')
    Invoke-HandoffTest 'abbreviated current revision matches' (ConvertTo-HandoffJson (New-Handoff 'signed-off')) 0 'status signed-off' @('-RequireSignedOff', '-CurrentRevision', '0123456')
    Invoke-HandoffTest 'consumer gate requires a revision outside Git' (ConvertTo-HandoffJson (New-Handoff 'signed-off')) 1 'CurrentRevision is required' @('-RequireSignedOff')

    $handoff = New-Handoff 'signed-off'
    $handoff.ownership.approvals = @()
    Invoke-HandoffTest 'signed-off without approvals fails' (ConvertTo-HandoffJson $handoff) 1 'must record at least one approval'

    $handoff = New-Handoff 'signed-off'
    $handoff.ownership.approvals = @([ordered]@{})
    Invoke-HandoffTest 'empty approval object fails' (ConvertTo-HandoffJson $handoff) 1 'ownership.approvals[1].approver is required'

    $handoff = New-Handoff 'signed-off'
    $handoff.ownership.approvals[0].scope = 'DO-999'
    Invoke-HandoffTest 'approval for an unknown object fails' (ConvertTo-HandoffJson $handoff) 1 "ownership.approvals[1].scope must be 'all' or a known affected object id"

    $handoff = New-Handoff 'signed-off'
    $handoff.ownership.approvals[0].approvedAt = '2025-01-16'
    Invoke-HandoffTest 'approval without a UTC timestamp fails' (ConvertTo-HandoffJson $handoff) 1 'ownership.approvals[1].approvedAt must be an ISO 8601 UTC timestamp'

    $handoff = New-Handoff 'signed-off'
    $handoff.ownership.approvals[0].approver = 'Someone else'
    Invoke-HandoffTest 'approval from someone other than the data owner fails' (ConvertTo-HandoffJson $handoff) 1 "ownership.dataOwner 'Synthetic data owner' has not approved: DO-001"

    $handoff = New-Handoff 'signed-off'
    $handoff.affectedObjects += [ordered]@{ id = 'DO-002'; type = 'Index'; name = 'IX_PERMIT_STATUS'; change = 'Rebuild.'; confidence = 'Inferred'; evidenceRefs = @() }
    Invoke-HandoffTest 'owner approval must cover every affected object' (ConvertTo-HandoffJson $handoff) 1 'has not approved: DO-002'
    $handoff.ownership.approvals[0].scope = 'all'
    Invoke-HandoffTest 'owner approval for all objects passes' (ConvertTo-HandoffJson $handoff) 0 'status signed-off, 2 affected object(s)'

    $handoff = New-Handoff
    $handoff.generatedAt = '2025-01-15T10:30:00+02:00'
    Invoke-HandoffTest 'offset timestamp fails on every PowerShell version' (ConvertTo-HandoffJson $handoff) 1 'generatedAt must be an ISO 8601 UTC timestamp'

    $handoff = New-Handoff
    $handoff.evidence[0].path = 'src/Missing.cs'
    Invoke-HandoffTest 'missing evidence file fails' (ConvertTo-HandoffJson $handoff) 1 "evidence EV-001 path 'src/Missing.cs' does not exist"

    $handoff = New-Handoff
    $handoff.evidence[0].endLine = 'twelve'
    Invoke-HandoffTest 'non-integer endLine fails' (ConvertTo-HandoffJson $handoff) 1 'endLine must be an integer'

    $handoff = New-Handoff
    $handoff.openItems[0].affects = @('DO-999')
    Invoke-HandoffTest 'open item affecting an unknown object fails' (ConvertTo-HandoffJson $handoff) 1 "affects unknown object 'DO-999'"

    $handoff = New-Handoff
    $handoff.affectedObjects[0].evidenceRefs = @('ev-001')
    Invoke-HandoffTest 'evidence references are case-sensitive' (ConvertTo-HandoffJson $handoff) 1 "unknown evidence 'ev-001'"

    $handoff = New-Handoff
    $handoff.artifactPaths = @('docs/modernization/missing.md')
    Invoke-HandoffTest 'missing artifact fails' (ConvertTo-HandoffJson $handoff) 1 'does not exist under the repository root'

    $handoff = New-Handoff
    $handoff.artifactPaths = @('../outside.md')
    Invoke-HandoffTest 'path traversal fails' (ConvertTo-HandoffJson $handoff) 1 "must be repository-relative without '..'"

    $handoff = New-Handoff
    $handoff.affectedObjects[0].evidenceRefs = @('EV-999')
    Invoke-HandoffTest 'unknown evidence reference fails' (ConvertTo-HandoffJson $handoff) 1 "unknown evidence 'EV-999'"

    $handoff = New-Handoff
    $handoff.necessity.evidenceRefs = @()
    Invoke-HandoffTest 'verified fact without evidence fails' (ConvertTo-HandoffJson $handoff) 1 'necessity.evidenceRefs must not be empty'

    $handoff = New-Handoff
    $handoff.openItems = @([ordered]@{ id = 'OI-001'; class = 'Later'; question = 'x' })
    Invoke-HandoffTest 'unknown open-item class fails' (ConvertTo-HandoffJson $handoff) 1 'class must be Blocking, Advisory, or Deferred'

    $handoff = New-Handoff
    $handoff.openItems = @([ordered]@{ id = 'OI-001'; class = 'Deferred' })
    Invoke-HandoffTest 'deferred item without fallback fails' (ConvertTo-HandoffJson $handoff) 1 'Deferred open item OI-001 requires fallback'

    $handoff = New-Handoff
    $handoff.status = 'confirmed'
    Invoke-HandoffTest 'unknown status fails' (ConvertTo-HandoffJson $handoff) 1 "status must be 'draft' or 'signed-off'"

    Invoke-HandoffTest 'single-item root array fails' ('[' + (ConvertTo-HandoffJson (New-Handoff 'signed-off')) + ']') 1 'must be a JSON object' @('-RequireSignedOff', '-CurrentRevision', $revision)
    Invoke-HandoffTest 'leading JSON whitespace before the root object passes' (" `t`r`n" + (ConvertTo-HandoffJson (New-Handoff))) 0 'status draft'
    Invoke-HandoffTest 'single-item root array after whitespace fails' (" `r`n[" + (ConvertTo-HandoffJson (New-Handoff)) + ']') 1 'must be a JSON object'

    $outside = Join-Path $fixtureRoot 'outside'
    New-Item -ItemType Directory -Path $outside -Force | Out-Null
    [System.IO.File]::WriteAllText((Join-Path $outside 'Evidence.cs'), "// Linked evidence`n", $utf8)
    $links = @(
        @{ Name = 'linked file'; Link = (Join-Path $fixtureRoot 'src/Linked.cs'); Target = (Join-Path $outside 'Evidence.cs'); Evidence = 'src/Linked.cs'; Directory = $false },
        @{ Name = 'linked directory'; Link = (Join-Path $fixtureRoot 'linked'); Target = $outside; Evidence = 'linked/Evidence.cs'; Directory = $true }
    )
    foreach ($link in $links) {
        if (-not (New-FixtureLink $link.Link $link.Target -Directory:$link.Directory)) {
            Write-Information -InformationAction Continue "Skipped: $($link.Name) evidence fails (this platform cannot create the link)"
            continue
        }
        $handoff = New-Handoff
        $handoff.evidence[0].path = $link.Evidence
        Invoke-HandoffTest "$($link.Name) evidence fails" (ConvertTo-HandoffJson $handoff) 1 'must not pass through a symbolic link or junction'
        Remove-FixtureLink $link.Link -Directory:$link.Directory
    }

    $gitRoot = Join-Path $fixtureRoot 'repo'
    New-Item -ItemType Directory -Path $gitRoot -Force | Out-Null
    Invoke-FixtureGit @('init', '-q') | Out-Null
    Write-FixtureFile 'docs/modernization/plan.md' "# Modernization plan`n"
    Write-FixtureFile 'src/Permit.cs' "// Synthetic evidence`n"
    $reviewed = Save-FixtureCommit 'Reviewed sources'
    $handoffPath = Write-GitHandoff $reviewed
    Save-FixtureCommit 'Sign off handoff' | Out-Null
    Invoke-HandoffTest 'committing the signed-off handoff keeps it current' '' 0 'descends from sourceRevision' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot

    Write-FixtureFile 'README.md' "Unrelated change`n"
    Save-FixtureCommit 'Unrelated change' | Out-Null
    Invoke-HandoffTest 'unrelated commits keep the handoff current' '' 0 'status signed-off' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot

    Write-FixtureFile 'README.md' "Uncommitted unrelated change`n"
    Write-FixtureFile 'notes.txt' "Untracked unrelated file`n"
    Invoke-HandoffTest 'uncommitted unrelated changes keep the handoff current' '' 0 'status signed-off' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-FixtureGit @('checkout', '-q', '--', 'README.md') | Out-Null
    Remove-Item -LiteralPath (Join-Path $gitRoot 'notes.txt')

    $current = Invoke-FixtureGit @('rev-parse', 'HEAD')
    $handoffPath = Write-GitHandoff $current
    Save-FixtureCommit 'Sign off at HEAD' | Out-Null
    $current = Invoke-FixtureGit @('rev-parse', 'HEAD')
    $handoffPath = Write-GitHandoff $current
    Write-FixtureFile 'src/Permit.cs' "// Unstaged evidence change`n"
    Invoke-HandoffTest 'unstaged evidence change at the source revision fails' '' 1 'referenced files have uncommitted changes: src/Permit.cs' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-HandoffTest 'explicit HEAD revision also checks the working tree' '' 1 'uncommitted changes' @('-RequireSignedOff', '-CurrentRevision', $current) -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-FixtureGit @('add', '--', 'src/Permit.cs') | Out-Null
    Invoke-HandoffTest 'staged evidence change fails' '' 1 'referenced files have uncommitted changes: src/Permit.cs' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-HandoffTest 'user can accept an uncommitted evidence change' '' 0 'Accepted by the user' @('-RequireSignedOff', '-AcceptRevisionMismatch') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-FixtureGit @('reset', '-q', '--hard') | Out-Null
    $handoffPath = Write-GitHandoff $current
    Remove-Item -LiteralPath (Join-Path $gitRoot 'src/Permit.cs')
    Write-FixtureFile 'src/Permit.cs' "// Untracked evidence`n"
    Invoke-FixtureGit @('rm', '-q', '--cached', '--', 'src/Permit.cs') | Out-Null
    Invoke-HandoffTest 'untracked evidence file fails' '' 1 'referenced files have uncommitted changes' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-FixtureGit @('reset', '-q', '--hard') | Out-Null

    Write-FixtureFile '.gitignore' "generated/`n"
    $ignoredHead = Save-FixtureCommit 'Ignore generated files'
    Write-FixtureFile 'generated/schema.sql' "-- Generated evidence`n"
    $handoff = New-Handoff 'signed-off'
    $handoff.sourceRevision = $ignoredHead
    $handoff.artifactPaths = @('docs/modernization/plan.md', 'generated/schema.sql')
    Write-FixtureFile 'docs/modernization/data-change-handoff.json' (ConvertTo-HandoffJson $handoff)
    Invoke-HandoffTest 'ignored referenced file fails' '' 1 'ignored by Git and cannot be verified: generated/schema.sql' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot

    $handoff = New-Handoff 'signed-off'
    $handoff.sourceRevision = $ignoredHead + 'a'
    Write-FixtureFile 'docs/modernization/data-change-handoff.json' (ConvertTo-HandoffJson $handoff)
    Invoke-HandoffTest 'unknown source revision sharing the HEAD prefix fails' '' 1 'could not be compared' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-FixtureGit @('reset', '-q', '--hard') | Out-Null
    Remove-Item -LiteralPath (Join-Path $gitRoot 'generated') -Recurse -Force

    Write-FixtureFile 'src/Permit.cs' "// Changed evidence`n"
    $changed = Save-FixtureCommit 'Change evidence'
    Invoke-HandoffTest 'changed evidence makes the handoff stale' '' 1 'referenced files changed since then: src/Permit.cs' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-HandoffTest 'a revision other than HEAD fails' '' 1 'must resolve to the checked-out HEAD' @('-RequireSignedOff', '-CurrentRevision', $reviewed, '-AcceptRevisionMismatch') -FilePath $handoffPath -RepoRoot $gitRoot
    Invoke-HandoffTest 'user can accept changed evidence' '' 0 'Accepted by the user' @('-RequireSignedOff', '-AcceptRevisionMismatch') -FilePath $handoffPath -RepoRoot $gitRoot

    $handoffPath = Write-GitHandoff $changed
    Save-FixtureCommit 'Refresh handoff' | Out-Null
    Invoke-FixtureGit @('checkout', '-q', '-b', 'other', $reviewed) | Out-Null
    Write-FixtureFile 'README.md' "Other branch`n"
    Save-FixtureCommit 'Other branch' | Out-Null
    $handoffPath = Write-GitHandoff $changed
    Invoke-HandoffTest 'non-ancestor source revision fails' '' 1 'is not an ancestor of the current revision' @('-RequireSignedOff') -FilePath $handoffPath -RepoRoot $gitRoot

    Invoke-HandoffTest 'invalid JSON fails' '{ "schemaVersion": ' 1 'Invalid JSON'
    Invoke-HandoffTest 'missing file exits 2' '' 2 'Handoff file not found' -FilePath (Join-Path $fixtureRoot 'missing.json')
}
finally {
    if (Test-Path -LiteralPath $fixtureRoot) {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
}

Write-Information -InformationAction Continue 'All data-change handoff tests passed.'
exit 0
