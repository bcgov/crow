[CmdletBinding()]
param([string]$MermaidCliPath)

$ErrorActionPreference = 'Stop'
$validatorPath = Join-Path $PSScriptRoot 'Test-SolutionArchitectureOutput.ps1'
$rendererPath = Join-Path $PSScriptRoot 'Render-SolutionArchitecture.ps1'
$powerShellPath = (Get-Process -Id $PID).Path
$utf8 = [System.Text.UTF8Encoding]::new($false)
$fixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) (
    'crow-solution-architecture-' + [guid]::NewGuid().ToString('N'))
$linkedHtmlTarget = "$fixtureRoot-linked-html.txt"
$linkedJsonTarget = "$fixtureRoot-linked-json.txt"

function Invoke-ValidatorTest {
    param(
        [string]$Name,
        [string]$Root,
        [string]$Phase,
        [bool]$ShouldPass,
        [string]$ExpectedMessage,
        [string]$CliPath = $MermaidCliPath
    )

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $arguments = @('-NoProfile', '-File', $validatorPath, '-RepoRoot', $Root, '-Phase', $Phase)
        if ($CliPath) {
            $arguments += @('-MermaidCliPath', $CliPath)
        }
        $result = & $powerShellPath @arguments 2>&1
        $passed = $LASTEXITCODE -eq 0
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($passed -ne $ShouldPass) {
        throw "$Name expected pass=$ShouldPass but pass=$passed.`n$($result -join [Environment]::NewLine)"
    }
    $normalizedOutput = [regex]::Replace(($result -join ' '), '\s+', ' ')
    if ($ExpectedMessage -and -not $normalizedOutput.Contains($ExpectedMessage)) {
        throw "$Name did not report '$ExpectedMessage'.`n$($result -join [Environment]::NewLine)"
    }
    Write-Information -InformationAction Continue "Passed: $Name"
}

function New-TestOutputLink {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Private test-fixture helper; unconditional setup or teardown is required for deterministic assertions and cleanup, not a user-facing operation.')]
    param(
        [string]$LinkPath,
        [string]$TargetPath
    )

    if ([System.IO.Path]::DirectorySeparatorChar -eq '\') {
        New-Item -ItemType Directory -Path $TargetPath | Out-Null
        [System.IO.File]::WriteAllText(
            (Join-Path $TargetPath 'sentinel.txt'),
            'unchanged',
            $utf8)
        New-Item -ItemType Junction -Path $LinkPath -Target $TargetPath | Out-Null
        return
    }

    [System.IO.File]::WriteAllText($TargetPath, 'unchanged', $utf8)
    New-Item -ItemType SymbolicLink -Path $LinkPath -Target $TargetPath | Out-Null
}

function Remove-TestOutputLink {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Private test-fixture helper; unconditional setup or teardown is required for deterministic assertions and cleanup, not a user-facing operation.')]
    param([string]$LinkPath)

    if ([System.IO.Path]::DirectorySeparatorChar -eq '\') {
        [System.IO.Directory]::Delete($LinkPath)
        return
    }

    Remove-Item -LiteralPath $LinkPath -Force
}

function Test-OutputLinkTargetUnchanged {
    param([string]$TargetPath)

    $sentinelPath = if ([System.IO.Path]::DirectorySeparatorChar -eq '\') {
        Join-Path $TargetPath 'sentinel.txt'
    }
    else {
        $TargetPath
    }
    return [System.IO.File]::ReadAllText($sentinelPath) -ceq 'unchanged'
}

$validDocument = @'
# Solution Architecture: Example

> Status: `Draft`
> Owner: Architecture Owner
> Last reviewed: `2026-09-15`

## 1. Decision Summary
Use a modular monolith. Treat <script>alert("unsafe")</script> as source text.
## 2. Scope and Context
The service supports a bounded workflow.
```mermaid
flowchart LR
    accDescr: A user sends a request to the application.
    User --> App
```
```mermaid
sequenceDiagram
    User->>App: Submit
    App-->>User: Accepted
```
| Actor | Goal | Primary path | Alternate or assisted path | Accessibility and language considerations |
| :--- | :--- | :--- | :--- | :--- |
| Applicant | Submit a request | Accessible web form | Staff-assisted service | Keyboard and plain-language support |
## 3. Evidence, Assumptions, and Interview Record
| Topic | Evidence or assumption | Status | Owner | Review or decision date |
| :--- | :--- | :--- | :--- | :--- |
| Scope | Confirmed with owner | Confirmed | Owner | 2026-09-15 |
## 4. Quality Attributes and Constraints
| Driver | Target or constraint | Priority | Evidence | Verification |
| :--- | :--- | :--- | :--- | :--- |
| Business criticality | Important service | Must | Owner | Review |
| Uptime | 99.9 percent | Must | Service requirement | Monitor |
| Recovery time objective (RTO) | Four hours | Must | Service requirement | Exercise |
| Recovery point objective (RPO) | One hour | Must | Service requirement | Restore test |
| Data classification | Protected B | Must | Classification review | Security review |
| Data retention and destruction | Seven years then destroy | Must | Records schedule | Audit |
## 5. Proposed Architecture
One deployable application.
```mermaid
classDiagram
    accDescr {
        One application class represents the deployable application.
    }
    class Application
```
| From | Interaction | To | Data or decision | Failure or recovery |
| :--- | :--- | :--- | :--- | :--- |
| User | Submit | Application | Request | Preserve draft and retry |
## 6. Technology Decisions, Defaults, and Fallbacks
| Decision | Preferred default considered | Selected option | Constraint or rationale | Fallback trigger and option | Consequence | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Deployment | Modular monolith | Modular monolith | One team | Independent scale requires services | Added operations | Confirmed |
## 7. Identity and Access
| Population or workload | Authentication and assurance | Authorization and protected resources | Lifecycle and revocation | Outage or assisted path | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Workforce | Government SSO | Resource policy | Offboarding revokes access | Fail closed | Confirmed |
## 8. Data, Integration, and Common Components
| Capability or flow | Owner and system of record | Contract and data purpose | Reuse decision | Failure, reconciliation, and recovery | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Notifications | Product owner | Status updates | Evaluate current common components | Queue and retry | Provisional |
## 9. Deployment and Operations
Health, observability, backup, recovery, support, and rollback are defined.
## 10. Security, Privacy, Accessibility, and Language
Security, privacy, accessibility, Unicode, and language controls are recorded.
## 11. Delivery and Evolution
Delivery is incremental, reversible, compatible, and governed by review gates.
## 12. Decisions, Risks, and Open Questions
| ID | Type | Decision, risk, or question | Owner | Due or review date | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| SA-001 | Decision | Use one deployable application | Owner | 2026-09-15 | Confirmed |
## 13. Sources and Freshness
| Source | Scope used | Authority or owner | Reviewed date | Confidence or limitation |
| :--- | :--- | :--- | :--- | :--- |
| Public guidance | Architecture | Service owner | 2026-09-15 | Current when reviewed |
'@

try {
    New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
    Invoke-ValidatorTest 'pre-write allows missing document' $fixtureRoot 'PreWrite' $true

    $docsPath = Join-Path $fixtureRoot 'docs'
    New-Item -ItemType Directory -Path $docsPath | Out-Null
    [System.IO.File]::WriteAllText(
        (Join-Path $docsPath 'solution-architecture.md'),
        $validDocument,
        $utf8)
    $markdownPath = Join-Path $docsPath 'solution-architecture.md'
    $htmlPath = Join-Path $docsPath 'solution-architecture.html'
    $stubPath = Join-Path $fixtureRoot 'stub-mmdc.ps1'
    [System.IO.File]::WriteAllText($stubPath, @'
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
[System.IO.File]::AppendAllText((Join-Path $PSScriptRoot 'mermaid-invocations.txt'), "render`n")
$options = @{}
for ($index = 0; $index -lt ($Arguments.Count - 1); $index++) {
    $options[$Arguments[$index]] = $Arguments[$index + 1]
}
$config = [System.IO.File]::ReadAllText($options['--configFile']) | ConvertFrom-Json
if ($config.securityLevel -ne 'strict' -or $config.htmlLabels -ne $false -or
    $config.deterministicIds -ne $true -or $options['--svgId'] -ne 'graph') {
    exit 2
}
$source = [System.IO.File]::ReadAllText($options['--input'])
if ($source -match '%% fail-cli') { exit 3 }
if ($source -match '%% missing-svg') { exit 0 }
$payload = '<text>' + [System.Net.WebUtility]::HtmlEncode($source) + '</text>'
if ($source -match '%% unsafe-svg') { $payload = '<script>alert(1)</script>' }
if ($source -match '%% remote-svg') { $payload = '<image href="https://example.com/image.png"/>' }
$svg = '<?xml version="1.0"?><svg id="graph" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">' +
    '<style>#graph .edge { marker-end: url(#arrow); }</style>' +
    '<defs><marker id="arrow"><path d="M0 0L1 1"/></marker></defs>' +
    '<g class="edge">' + $payload + '</g></svg>'
[System.IO.File]::WriteAllText($options['--output'], $svg)
exit 0
'@, $utf8)
    if (-not $MermaidCliPath) {
        $MermaidCliPath = $stubPath
    }
    $PSDefaultParameterValues = @{
        'Render-SolutionArchitecture.ps1:MermaidCliPath' = $MermaidCliPath
    }
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'valid document accepted' $fixtureRoot 'PostWrite' $true
    $renderedHtml = [System.IO.File]::ReadAllText($htmlPath)
    if ($renderedHtml -match '<script>alert') {
        throw 'Renderer did not HTML-encode untrusted source text.'
    }
    if ($renderedHtml.Contains("`r")) {
        throw 'Renderer output contains platform-specific carriage returns.'
    }
    $svgMatches = [regex]::Matches($renderedHtml, '<svg\b[^>]*>')
    if ($svgMatches.Count -ne 3) {
        throw 'Renderer did not render every Mermaid block as inline SVG.'
    }
    foreach ($svgMatch in $svgMatches) {
        if ($svgMatch.Value -notmatch 'role="img" aria-labelledby="([^"]+) ([^"]+)"') {
            throw 'A rendered diagram is missing an associated text alternative.'
        }
        $captionId = $Matches[1]
        $descriptionId = $Matches[2]
        if (-not $renderedHtml.Contains('<figcaption id="' + $captionId + '">') -or
            -not $renderedHtml.Contains('<div id="' + $descriptionId + '">')) {
            throw 'A rendered diagram is missing an accessible caption.'
        }
    }
    if ($renderedHtml -notmatch '<p>A user sends a request to the application\.</p>' -or
        $renderedHtml -notmatch '<p>One application class represents the deployable application\.</p>' -or
        $renderedHtml -notmatch '<li><strong>User</strong> <span>Submit</span> to <strong>App</strong></li>') {
        throw 'Renderer lost an authored description or the existing readable flow alternative.'
    }
    $identifiers = @([regex]::Matches($renderedHtml, '\sid="([^"]+)"') |
        ForEach-Object { $_.Groups[1].Value })
    if (($identifiers | Select-Object -Unique).Count -ne $identifiers.Count) {
        throw 'Multiple diagrams have colliding identifiers.'
    }
    if ($renderedHtml -notmatch 'url\(#sa-2-scope-and-context-1-' -or
        $renderedHtml -notmatch '<code class="language-mermaid">') {
        throw 'Renderer did not preserve SVG references or the encoded Mermaid source.'
    }
    Write-Information -InformationAction Continue 'Passed: renderer output is safe, rich, and newline-stable'

    $classOnlyDocument = [regex]::Replace(
        $validDocument,
        '(?ms)^```mermaid\r?\n(?:flowchart|sequenceDiagram)\b.*?^```[ \t]*\r?\n',
        '')
    [System.IO.File]::WriteAllText($markdownPath, $classOnlyDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'standalone described class diagram accepted' $fixtureRoot 'PostWrite' $true

    $emptyDiagramsDocument = [regex]::Replace(
        $validDocument,
        '(?ms)(^```mermaid[ \t]*\r?\n).*?(^```[ \t]*\r?$)',
        ('$1' + "`n" + '$2'))
    [System.IO.File]::WriteAllText($markdownPath, $emptyDiagramsDocument, $utf8)
    Invoke-ValidatorTest 'empty Mermaid diagrams rejected' $fixtureRoot 'PostWrite' $false `
        -ExpectedMessage 'Solution architecture document requires a populated Mermaid diagram.'
    [System.IO.File]::WriteAllText($markdownPath, $validDocument, $utf8)
    [System.IO.File]::WriteAllText($htmlPath, $renderedHtml, $utf8)

    $jsonPath = Join-Path $docsPath 'solution-architecture-data.json'
    $invocationLog = Join-Path $fixtureRoot 'mermaid-invocations.txt'
    foreach ($includeJson in @($false, $true)) {
        $renderOptions = @{ MermaidCliPath = $stubPath }
        if ($includeJson) {
            $renderOptions.JsonOutputPath = $jsonPath
        }
        & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
            -OutputPath $htmlPath @renderOptions
        [System.IO.File]::WriteAllText($invocationLog, '')
        Invoke-ValidatorTest "outputs accepted with optional JSON=$includeJson" `
            $fixtureRoot 'PostWrite' $true -CliPath $stubPath
        $invocationCount = [System.IO.File]::ReadAllLines($invocationLog).Length
        if ($invocationCount -ne $svgMatches.Count) {
            throw "Expected one Mermaid invocation per diagram, got $invocationCount for $($svgMatches.Count) diagrams."
        }
    }
    Write-Information -InformationAction Continue 'Passed: each diagram renders once with or without optional JSON'
    Remove-Item -LiteralPath $jsonPath -Force
    [System.IO.File]::WriteAllText($htmlPath, $renderedHtml, $utf8)

    [System.IO.File]::WriteAllText($jsonPath, '{"sentinel":true}', $utf8)
    foreach ($failureCase in @(
        @{ Source = '%% fail-cli'; Message = 'Mermaid rendering failed' },
        @{ Source = '%% missing-svg'; Message = 'produced no SVG' },
        @{ Source = '%% unsafe-svg'; Message = 'failed sanitization' },
        @{ Source = '%% remote-svg'; Message = 'failed sanitization' },
        @{ Source = 'click User "https://example.com"'; Message = 'click interactions are not allowed' },
        @{ Source = '%%{init: {"securityLevel":"loose"}}%%'; Message = 'init directives are not allowed' }
    )) {
        $invalidDiagram = $validDocument.Replace('User --> App', "User --> App`n$($failureCase.Source)")
        [System.IO.File]::WriteAllText($markdownPath, $invalidDiagram, $utf8)
        $rejected = $false
        try {
            & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
                -OutputPath $htmlPath -JsonOutputPath $jsonPath -MermaidCliPath $stubPath
        }
        catch {
            $rejected = $_.Exception.Message.Contains($failureCase.Message)
        }
        if (-not $rejected -or [System.IO.File]::ReadAllText($htmlPath) -cne $renderedHtml -or
            [System.IO.File]::ReadAllText($jsonPath) -cne '{"sentinel":true}') {
            throw "Renderer did not reject '$($failureCase.Source)' without changing its outputs."
        }
    }
    [System.IO.File]::WriteAllText($markdownPath, $validDocument, $utf8)
    $missingCliRejected = $false
    try {
        & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
            -OutputPath $htmlPath -MermaidCliPath (Join-Path $fixtureRoot 'missing-mmdc')
    }
    catch {
        $missingCliRejected = $_.Exception.Message -match 'preinstalled Mermaid CLI'
    }
    if (-not $missingCliRejected -or [System.IO.File]::ReadAllText($htmlPath) -cne $renderedHtml) {
        throw 'Renderer did not fail clearly for an unavailable Mermaid CLI without replacing HTML.'
    }
    Remove-Item -LiteralPath $jsonPath -Force
    Write-Information -InformationAction Continue 'Passed: CLI failures and unsafe diagrams leave outputs unchanged'

    $withoutDescription = [regex]::Replace(
        $renderedHtml, '(?s)(<div id="[^"]+-description">).*?(</div>)', '$1$2')
    [System.IO.File]::WriteAllText($htmlPath, $withoutDescription, $utf8)
    Invoke-ValidatorTest 'missing diagram text alternative rejected' $fixtureRoot 'PostWrite' $false
    [System.IO.File]::WriteAllText($htmlPath, $renderedHtml, $utf8)

    [System.IO.File]::WriteAllText(
        (Join-Path $docsPath 'solution-architecture.md'),
        '# Solution Architecture: {{SOLUTION_NAME}}',
        $utf8)
    Invoke-ValidatorTest 'incomplete document rejected' $fixtureRoot 'PostWrite' $false

    [System.IO.File]::WriteAllText(
        (Join-Path $docsPath 'solution-architecture.md'),
        $validDocument,
        $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    [System.IO.File]::AppendAllText($htmlPath, '<!-- tampered -->', $utf8)
    Invoke-ValidatorTest 'stale HTML rejected' $fixtureRoot 'PostWrite' $false

    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath `
        -JsonOutputPath $jsonPath
    Invoke-ValidatorTest 'derived JSON accepted' $fixtureRoot 'PostWrite' $true
    $changedJson = [System.IO.File]::ReadAllText($jsonPath) | ConvertFrom-Json
    $changedJson.title = 'Different architecture'
    [System.IO.File]::WriteAllText($jsonPath, ($changedJson | ConvertTo-Json -Depth 5), $utf8)
    Invoke-ValidatorTest 'changed derived JSON rejected' $fixtureRoot 'PostWrite' $false `
        -ExpectedMessage 'Solution architecture JSON does not match the deterministic rendering.'
    [System.IO.File]::WriteAllText(
        $jsonPath,
        ('{"sourceSha256":"' + ('0' * 64) + '","sections":[]}'),
        $utf8)
    Invoke-ValidatorTest 'unrelated JSON rejected' $fixtureRoot 'PostWrite' $false `
        -ExpectedMessage 'Optional solution architecture JSON is stale relative to the canonical Markdown.'

    Remove-Item -LiteralPath $jsonPath -Force
    $sourceLessDocument = $validDocument -replace (
        '(?ms)(## 13\. Sources and Freshness\r?\n).*'
    ), '$1| Source | Scope used | Authority or owner | Reviewed date | Confidence or limitation |'
    [System.IO.File]::WriteAllText($markdownPath, $sourceLessDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'date outside sources rejected' $fixtureRoot 'PostWrite' $false

    $unresolvedDocument = $validDocument.Replace(
        '> Status: `Draft`',
        '> Status: `Draft / Decision-ready / Approved / Superseded`')
    [System.IO.File]::WriteAllText($markdownPath, $unresolvedDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'unresolved status rejected' $fixtureRoot 'PostWrite' $false

    $unresolvedDecisionTypeDocument = $validDocument.Replace(
        '| SA-001 | Decision | Use one deployable application | Owner | 2026-09-15 | Confirmed |',
        '| SA-001 | Decision / Risk / Question | Use one deployable application | Owner | 2026-09-15 | Confirmed |')
    [System.IO.File]::WriteAllText($markdownPath, $unresolvedDecisionTypeDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'unresolved decision type rejected' $fixtureRoot 'PostWrite' $false

    $blankIdentityDocument = $validDocument.Replace(
        '| Workforce | Government SSO | Resource policy | Offboarding revokes access | Fail closed | Confirmed |',
        '| | | | | | |')
    [System.IO.File]::WriteAllText($markdownPath, $blankIdentityDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'blank required row rejected' $fixtureRoot 'PostWrite' $false

    $blankHomeworkDocument = $validDocument.Replace(
        '| Recovery point objective (RPO) | One hour | Must | Service requirement | Restore test |',
        '| Recovery point objective (RPO) | | | | |')
    [System.IO.File]::WriteAllText($markdownPath, $blankHomeworkDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'blank homework value rejected' $fixtureRoot 'PostWrite' $false

    $placeholderHomeworkDocument = $validDocument.Replace(
        '| Recovery point objective (RPO) | One hour | Must | Service requirement | Restore test |',
        '| Recovery point objective (RPO) | - | Must | Service requirement | Restore test |')
    [System.IO.File]::WriteAllText($markdownPath, $placeholderHomeworkDocument, $utf8)
    & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
        -OutputPath $htmlPath
    Invoke-ValidatorTest 'placeholder homework value rejected' $fixtureRoot 'PostWrite' $false

    $outsidePath = Join-Path $fixtureRoot 'outside.html'
    $pathGuarded = $false
    try {
        & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
            -OutputPath $outsidePath
    }
    catch {
        $pathGuarded = $true
    }
    if (-not $pathGuarded -or (Test-Path -LiteralPath $outsidePath)) {
        throw 'Renderer accepted an output path outside docs.'
    }
    Write-Information -InformationAction Continue 'Passed: renderer output path guarded'

    Remove-Item -LiteralPath $htmlPath -Force
    New-TestOutputLink -LinkPath $htmlPath -TargetPath $linkedHtmlTarget
    $htmlLinkGuarded = $false
    try {
        & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
            -OutputPath $htmlPath
    }
    catch {
        $htmlLinkGuarded = $_.Exception.Message -match (
            'output traverses a symbolic link or junction')
    }
    if (-not $htmlLinkGuarded -or -not (Test-OutputLinkTargetUnchanged $linkedHtmlTarget)) {
        throw 'Renderer followed an existing HTML output symbolic link.'
    }
    Remove-TestOutputLink $htmlPath
    Write-Information -InformationAction Continue 'Passed: renderer HTML symbolic-link target guarded'

    New-TestOutputLink -LinkPath $jsonPath -TargetPath $linkedJsonTarget
    $jsonLinkGuarded = $false
    try {
        & $rendererPath -RepoRoot $fixtureRoot -MarkdownPath $markdownPath `
            -OutputPath $htmlPath -JsonOutputPath $jsonPath
    }
    catch {
        $jsonLinkGuarded = $_.Exception.Message -match (
            'output traverses a symbolic link or junction')
    }
    if (-not $jsonLinkGuarded -or -not (Test-OutputLinkTargetUnchanged $linkedJsonTarget)) {
        throw 'Renderer followed an existing JSON output symbolic link.'
    }
    Remove-TestOutputLink $jsonPath
    Write-Information -InformationAction Continue 'Passed: renderer JSON symbolic-link target guarded'
}
finally {
    if (Test-Path -LiteralPath $fixtureRoot) {
        Remove-Item -LiteralPath $fixtureRoot -Recurse -Force
    }
    foreach ($linkedTarget in @($linkedHtmlTarget, $linkedJsonTarget)) {
        if (Test-Path -LiteralPath $linkedTarget) {
            Remove-Item -LiteralPath $linkedTarget -Recurse -Force
        }
    }
}

# Expected failing child validations leave a non-zero native process status.
# Set the suite result explicitly after every assertion and cleanup succeeds.
exit 0
