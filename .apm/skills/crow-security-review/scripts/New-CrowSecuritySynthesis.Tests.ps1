[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$scriptRoot = $PSScriptRoot
$synthesisScript = Join-Path $scriptRoot 'New-CrowSecuritySynthesis.ps1'
$reportValidator = Join-Path $scriptRoot 'Test-CrowSecurityReviewOutput.ps1'
$ciScanner = Join-Path $scriptRoot 'Find-CrowSecurityCiGates.ps1'
$powerShellPath = (Get-Process -Id $PID).Path
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) (
    'crow-security-synthesis-' + [guid]::NewGuid().ToString('N'))
$inputPath = Join-Path $tempRoot 'input.json'
$docsPath = Join-Path $tempRoot 'docs'
$outputPath = Join-Path $docsPath 'security-review-synthesis.json'
$reportPath = Join-Path $docsPath 'security-review.md'
$utf8 = [System.Text.UTF8Encoding]::new($false)

function Write-Json {
    param(
        [string]$Path,
        [object]$Value
    )
    [System.IO.File]::WriteAllText(
        $Path,
        ($Value | ConvertTo-Json -Depth 30),
        $utf8)
}

function Assert-CommandFailure {
    param(
        [string]$Name,
        [string]$Script,
        [string[]]$Arguments
    )

    $previousErrorActionPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $powerShellPath -NoProfile -File $Script @Arguments *> $null
    }
    finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($LASTEXITCODE -eq 0) {
        throw "$Name expected failure."
    }
}

try {
    [System.IO.Directory]::CreateDirectory($tempRoot) | Out-Null
    $testData = [ordered]@{
        schemaVersion = '1.1'
        serviceName = 'sample'
        sourceRevision = '0123456789abcdef'
        evidence = @(
            [ordered]@{
                id = 'EV-001'
                path = 'src/auth.cs'
                startLine = 10
                endLine = 12
                summary = 'Synthetic evidence.'
            }
        )
        stride = @(
            [ordered]@{
                component = 'API boundary'
                S = 'High'
                T = 'Medium'
                R = 'Unknown'
                I = 'Low'
                D = 'Medium'
                E = 'N/A'
                evidenceRefs = @('EV-001')
                rationale = 'Synthetic STRIDE rationale without Markdown separators.'
            }
        )
        components = @(
            [ordered]@{ name = 'api'; exposure = 'External' },
            [ordered]@{ name = 'worker'; exposure = 'Internal' }
        )
        findings = @(
            [ordered]@{
                findingId = 'SEC-001'
                title = 'Synthetic high finding'
                severity = 'High'
                classification = 'Confirmed'
                components = @('api')
                domains = @('Authentication')
                validation = [ordered]@{
                    disposition = 'Confirmed'
                    resolution = 'Accepted'
                    rationale = ''
                }
            },
            [ordered]@{
                findingId = 'SEC-002'
                title = 'Synthetic medium finding'
                severity = 'Medium'
                classification = 'Probable'
                components = @('api', 'worker')
                domains = @('Logging')
                validation = [ordered]@{
                    disposition = 'PartiallyConfirmed'
                    resolution = 'Adjusted'
                    adjustedSeverity = 'Low'
                    rationale = 'Synthetic validation adjustment.'
                }
            }
        )
        themes = @(
            [ordered]@{
                themeId = 'THEME-001'
                title = 'Synthetic cross-domain theme'
                sourceFindingIds = @('SEC-001', 'SEC-002')
            }
        )
        chains = @(
            [ordered]@{
                name = 'synthetic-chain'
                risk = 'High'
                confidence = 'Medium'
                sourceFindingIds = @('SEC-001', 'SEC-002')
                edges = @(
                    [ordered]@{
                        from = 'SEC-001'
                        to = 'SEC-002'
                        type = 'contributes-to'
                        evidenceRefs = @('EV-001')
                    }
                )
                preconditions = @(
                    [ordered]@{
                        statement = 'Synthetic verified precondition.'
                        status = 'Verified'
                        evidenceRefs = @('EV-001')
                    }
                )
            }
        )
    }
    Write-Json $inputPath $testData
    & $synthesisScript -InputPath $inputPath -OutputPath $outputPath | Out-Null
    $result = [System.IO.File]::ReadAllText($outputPath) | ConvertFrom-Json

    if ($result.schemaVersion -cne '1.1' -or
        $result.summary.totalFindings -ne 2 -or
        $result.summary.highCount -ne 1 -or
        $result.summary.lowCount -ne 1) {
        throw 'Synthesis schema or counts did not apply the expected contract and validation adjustments.'
    }
    if ($result.componentPriorities[0].component -ne 'api' -or
        $result.componentPriorities[0].priorityScore -ne 11.7) {
        throw "Component priority score was not calculated as expected: $($result.componentPriorities[0].component) / $($result.componentPriorities[0].priorityScore)."
    }
    if ($result.chains[0].chainId -notmatch '^CHAIN-[A-F0-9]{8}$') {
        throw 'Deterministic chain ID was not generated.'
    }
    if ($result.evidence.Count -ne 1 -or
        $result.evidence[0].id -ne 'EV-001' -or
        $result.evidence[0].path -ne 'src/auth.cs' -or
        $result.evidence[0].startLine -ne 10 -or
        $result.evidence[0].endLine -ne 12 -or
        $result.evidence[0].summary -ne 'Synthetic evidence.') {
        throw 'Validated evidence records were not preserved in the synthesis.'
    }
    if ($result.chains[0].edges[0].evidenceRefs[0] -notin @($result.evidence.id)) {
        throw 'A chain evidence reference could not be resolved from synthesis evidence.'
    }
    $savedEvidenceIds = $testData.evidence
    $testData.evidence += [ordered]@{
        id = 'EV|002'
        path = 'src/other.cs'
        startLine = 20
        endLine = 20
        summary = 'Synthetic unreferenced evidence.'
    }
    Write-Json $inputPath $testData
    Assert-CommandFailure 'all v1.1 evidence IDs must be table safe' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.evidence = $savedEvidenceIds

    if ($result.stride.Count -ne 1 -or
        $result.stride[0].component -ne 'API boundary' -or
        $result.stride[0].R -ne 'Unknown' -or
        $result.stride[0].E -ne 'N/A' -or
        $result.stride[0].evidenceRefs[0] -ne 'EV-001' -or
        $result.stride[0].rationale -ne 'Synthetic STRIDE rationale without Markdown separators.') {
        throw 'Validated STRIDE rows were not preserved in the synthesis.'
    }

    $testData.schemaVersion = '1.0'
    Write-Json $inputPath $testData
    Assert-CommandFailure 'schemaVersion 1.0 must not include structured STRIDE input' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.schemaVersion = '1.1'

    $legacyInput = [ordered]@{}
    foreach ($property in $testData.GetEnumerator()) {
        if ($property.Key -cne 'stride') {
            $legacyInput[$property.Key] = $property.Value
        }
    }
    $legacyInput.schemaVersion = '1.0'
    Write-Json $inputPath $legacyInput
    & $synthesisScript -InputPath $inputPath -OutputPath $outputPath | Out-Null
    $legacyResult = [System.IO.File]::ReadAllText($outputPath) | ConvertFrom-Json
    if ($legacyResult.schemaVersion -cne '1.0' -or
        $null -ne $legacyResult.PSObject.Properties['stride']) {
        throw 'Legacy synthesis schemaVersion 1.0 did not retain its compatible output shape.'
    }
    Write-Json $inputPath $testData
    & $synthesisScript -InputPath $inputPath -OutputPath $outputPath | Out-Null
    $result = [System.IO.File]::ReadAllText($outputPath) | ConvertFrom-Json

    $summary = $result.summary
    $chainId = $result.chains[0].chainId
    $stride = $result.stride[0]
    $report = @"
---
document_type: security-review
report_scope: SingleApp
service_name: sample
service_path: .
synthesis_artifact: docs/security-review-synthesis.json
source_revision: $($result.sourceRevision)
total_findings: $($summary.totalFindings)
critical_count: $($summary.criticalCount)
high_count: $($summary.highCount)
medium_count: $($summary.mediumCount)
low_count: $($summary.lowCount)
informational_count: $($summary.informationalCount)
confirmed_count: $($summary.confirmedCount)
probable_count: $($summary.probableCount)
finding_chain_count: $($summary.chainCount)
unresolved_validation_count: $($summary.unresolvedValidationCount)
component_priority_model: crow-v1
---

## 11. Advanced Security Frameworks
### STRIDE Threat Model Summary
| Component | Spoofing | Tampering | Repudiation | Information Disclosure | Denial of Service | Elevation of Privilege | Evidence IDs | Rationale |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| $($stride.component) | $($stride.S) | $($stride.T) | $($stride.R) | $($stride.I) | $($stride.D) | $($stride.E) | $($stride.evidenceRefs -join ', ') | $($stride.rationale) |

## 12. Security Finding Synthesis & Assurance
### Architecture handoff
Validated.
### Security control assurance
Assessed.
### Cross-cutting themes
THEME-001
### Evidence-backed attack paths
$chainId
### Component remediation priority
| Rank | Component | Exposure | Active Findings | Domains | Base | Breadth | Exposure Factor | Priority Score |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | api | External | 2 | 2 | 8.5 | 1.1 | 1.25 | 11.7 |
| 2 | worker | Internal | 1 | 1 | 0.5 | 1 | 1 | 0.5 |
### Validation adjudication
| Finding ID | Validation Disposition | Difference Found | Resolution | Effective Severity / Scope | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| SEC-001 | Confirmed | None | Accepted | High | EV-001 |
| SEC-002 | PartiallyConfirmed | Severity | Adjusted | Low | EV-001 |

## 13. Vulnerability Findings Detail
SEC-001
SEC-002
"@
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)
    & $reportValidator -ReportPath $reportPath -SynthesisPath $outputPath | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'Valid security report did not pass validation.'
    }
    $incompleteEvidenceSynthesis = [ordered]@{}
    foreach ($property in $result.PSObject.Properties) {
        $incompleteEvidenceSynthesis[$property.Name] = $property.Value
    }
    $incompleteEvidenceSynthesis.evidence = @([ordered]@{
        id = 'EV-001'
        path = 'src/auth.cs'
        startLine = 10
        endLine = 12
    })
    Write-Json $outputPath $incompleteEvidenceSynthesis
    Assert-CommandFailure 'security review output requires complete evidence records' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)
    Write-Json $outputPath $result

    $legacySynthesis = [ordered]@{}
    foreach ($property in $result.PSObject.Properties) {
        if ($property.Name -cne 'stride') {
            $legacySynthesis[$property.Name] = $property.Value
        }
    }
    $legacySynthesis.schemaVersion = '1.0'
    $legacyStrideSection = @'
### STRIDE Threat Model Summary
| Component | Spoofing | Tampering | Repudiation | Info Disclosure | DoS | Elevation of Privilege |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| API boundary | High | Medium | Unknown | Low | Medium | N/A |
'@.Trim()
    $legacyReport = [regex]::Replace(
        $report,
        '(?ms)^### STRIDE Threat Model Summary\s*\r?\n.*?(?=^## 12\. Security Finding Synthesis & Assurance\s*$)',
        "$legacyStrideSection`n`n")
    Write-Json $outputPath $legacySynthesis
    [System.IO.File]::WriteAllText($reportPath, $legacyReport, $utf8)
    & $reportValidator -ReportPath $reportPath -SynthesisPath $outputPath | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'A complete legacy v1.0 STRIDE table did not pass validation.'
    }
    Write-Json $outputPath $legacySynthesis
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)
    Assert-CommandFailure 'v1.0 security review must use the legacy seven-column table' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)

    $legacySynthesisWithStride = [ordered]@{}
    foreach ($property in $legacySynthesis.GetEnumerator()) {
        $legacySynthesisWithStride[$property.Key] = $property.Value
    }
    $legacySynthesisWithStride.stride = @($result.stride)
    Write-Json $outputPath $legacySynthesisWithStride
    [System.IO.File]::WriteAllText($reportPath, $legacyReport, $utf8)
    Assert-CommandFailure 'schemaVersion 1.0 cannot contain structured STRIDE data' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)

    Write-Json $outputPath $result
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)

    [System.IO.File]::WriteAllText(
        $reportPath,
        $report.Replace(
            'Component | Spoofing | Tampering | Repudiation',
            'Component | Tampering | Spoofing | Repudiation'),
        $utf8)
    Assert-CommandFailure 'security review requires canonical STRIDE header order' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)

    $strideMarkdownRow = "| $($stride.component) | $($stride.S) | $($stride.T) | $($stride.R) | $($stride.I) | $($stride.D) | $($stride.E) | $($stride.evidenceRefs -join ', ') | $($stride.rationale) |"
    $componentNamedSynthesis = [ordered]@{}
    foreach ($property in $result.PSObject.Properties) {
        $componentNamedSynthesis[$property.Name] = $property.Value
    }
    $componentNamedStrideRow = [ordered]@{}
    foreach ($property in $stride.PSObject.Properties) {
        $componentNamedStrideRow[$property.Name] = $property.Value
    }
    $componentNamedStrideRow.component = 'Component'
    $componentNamedSynthesis.stride = @($componentNamedStrideRow)
    $componentNamedMarkdownRow = $strideMarkdownRow.Replace(
        "| $($stride.component) |",
        '| Component |')
    $componentNamedReport = $report.Replace(
        $strideMarkdownRow,
        $componentNamedMarkdownRow)
    Write-Json $outputPath $componentNamedSynthesis
    [System.IO.File]::WriteAllText($reportPath, $componentNamedReport, $utf8)
    & $reportValidator -ReportPath $reportPath -SynthesisPath $outputPath | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'A valid STRIDE component named Component did not pass validation.'
    }
    Write-Json $outputPath $result
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)

    [System.IO.File]::WriteAllText(
        $reportPath,
        $report.Replace($strideMarkdownRow, ''),
        $utf8)
    Assert-CommandFailure 'security review requires every synthesized STRIDE row' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)

    [System.IO.File]::WriteAllText(
        $reportPath,
        $report.Replace(
            $strideMarkdownRow,
            $strideMarkdownRow.Replace('| High |', '| Low |')),
        $utf8)
    Assert-CommandFailure 'security review STRIDE ratings must match synthesis' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)

    $monorepoReportDirectory = Join-Path $docsPath 'sample'
    [System.IO.Directory]::CreateDirectory($monorepoReportDirectory) | Out-Null
    $monorepoReportPath = Join-Path $monorepoReportDirectory 'security-review.md'
    $monorepoSynthesisPath = Join-Path $monorepoReportDirectory 'security-review-synthesis.json'
    $monorepoReport = $report.Replace(
        'report_scope: SingleApp',
        'report_scope: Monorepo').Replace(
        'service_path: .',
        'service_path: services/sample').Replace(
        'synthesis_artifact: docs/security-review-synthesis.json',
        'synthesis_artifact: docs/sample/security-review-synthesis.json')
    [System.IO.File]::WriteAllText($monorepoReportPath, $monorepoReport, $utf8)
    [System.IO.File]::Copy($outputPath, $monorepoSynthesisPath, $true)
    & $reportValidator -ReportPath $monorepoReportPath -SynthesisPath $monorepoSynthesisPath | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw 'Valid monorepo security report did not pass validation.'
    }
    foreach ($requiredScopeField in @('report_scope', 'service_name', 'service_path')) {
        $missingScopeFieldReport = [regex]::Replace(
            $monorepoReport,
            '(?m)^' + [regex]::Escape($requiredScopeField) + ':[^\r\n]*\r?\n',
            '')
        [System.IO.File]::WriteAllText(
            $monorepoReportPath,
            $missingScopeFieldReport,
            $utf8)
        Assert-CommandFailure "monorepo report requires $requiredScopeField" $reportValidator @(
            '-ReportPath', $monorepoReportPath,
            '-SynthesisPath', $monorepoSynthesisPath)
    }
    [System.IO.File]::WriteAllText(
        $monorepoReportPath,
        $monorepoReport.Replace(
            'service_path: services/sample',
            'service_path: ../services/sample'),
        $utf8)
    Assert-CommandFailure 'monorepo service path must be repository-relative' $reportValidator @(
        '-ReportPath', $monorepoReportPath,
        '-SynthesisPath', $monorepoSynthesisPath)
    [System.IO.File]::WriteAllText($monorepoReportPath, $monorepoReport, $utf8)

    [System.IO.File]::WriteAllText(
        $reportPath,
        $report.Replace(
            'synthesis_artifact: docs/security-review-synthesis.json',
            'synthesis_artifact: docs/incorrect-security-synthesis.json'),
        $utf8)
    Assert-CommandFailure 'incorrect synthesis artifact path' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)
    [System.IO.File]::WriteAllText(
        $reportPath,
        $report.Replace(
            '| 1 | api | External | 2 | 2 | 8.5 | 1.1 | 1.25 | 11.7 |',
            '| 1 | api | External | 2 | 2 | 8.5 | 1.1 | 1.25 | 11.8 |'),
        $utf8)
    Assert-CommandFailure 'altered component priority row' $reportValidator @(
        '-ReportPath', $reportPath,
        '-SynthesisPath', $outputPath)
    [System.IO.File]::WriteAllText($reportPath, $report, $utf8)

    $savedEvidence = $testData.evidence
    $testData.evidence = @([ordered]@{ id = 'EV-001' })
    Write-Json $inputPath $testData
    Assert-CommandFailure 'evidence requires complete source details' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.evidence = $savedEvidence

    $testData.evidence[0].path = '../outside.cs'
    Write-Json $inputPath $testData
    Assert-CommandFailure 'evidence path must remain repository-relative' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.evidence[0].path = 'src/auth.cs'

    $testData.evidence[0].endLine = 9
    Write-Json $inputPath $testData
    Assert-CommandFailure 'evidence line range must be ordered' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.evidence[0].endLine = 12

    $testData.evidence[0].summary = ''
    Write-Json $inputPath $testData
    Assert-CommandFailure 'evidence summary must be present' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.evidence[0].summary = 'Synthetic evidence.'

    $savedStride = $testData.stride
    $testData.stride = @()
    Write-Json $inputPath $testData
    Assert-CommandFailure 'STRIDE input must not be empty' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.stride = $savedStride

    $testData.stride[0].S = 'Moderate'
    Write-Json $inputPath $testData
    Assert-CommandFailure 'STRIDE ratings must use supported values' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.stride[0].S = 'High'

    $testData.stride[0].evidenceRefs = @('EV-999')
    Write-Json $inputPath $testData
    Assert-CommandFailure 'STRIDE evidence references must resolve' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.stride[0].evidenceRefs = @('EV-001')

    $testData.stride[0].evidenceRefs = @([int]1)
    Write-Json $inputPath $testData
    Assert-CommandFailure 'STRIDE evidence references must be strings' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.stride[0].evidenceRefs = @('EV-001')

    $testData.stride[0].evidenceRefs = @('EV-001|EV-002')
    Write-Json $inputPath $testData
    Assert-CommandFailure 'STRIDE evidence references must be table safe' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.stride[0].evidenceRefs = @('EV-001')

    $testData.stride[0].evidenceRefs = @('EV-001', 'EV-001')
    Write-Json $inputPath $testData
    Assert-CommandFailure 'STRIDE evidence references must not repeat' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.stride[0].evidenceRefs = @('EV-001')

    $testData.findings[0].validation.resolution = 'Pending'
    Write-Json $inputPath $testData
    Assert-CommandFailure 'pending adjudication' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.findings[0].validation.resolution = 'Accepted'

    $testData.chains[0].edges[0].evidenceRefs = @()
    Write-Json $inputPath $testData
    Assert-CommandFailure 'chain edge without evidence' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.chains[0].edges[0].evidenceRefs = @('EV-001')

    $testData.findings[1].validation.disposition = 'Disputed'
    $testData.findings[1].validation.resolution = 'Removed'
    $testData.findings[1].validation.rationale = 'Synthetic removal.'
    $testData.findings[1].validation.adjustedSeverity = ''
    $savedThemes = $testData.themes
    $savedChains = $testData.chains
    $testData.themes = @()
    $testData.chains = @()
    Write-Json $inputPath $testData
    & $synthesisScript -InputPath $inputPath -OutputPath $outputPath | Out-Null
    $removedResult = [System.IO.File]::ReadAllText($outputPath) | ConvertFrom-Json
    if ($removedResult.summary.totalFindings -ne 1 -or
        $removedResult.findings[1].active) {
        throw 'Removed adjudication remained active.'
    }

    $testData.findings[0].validation.resolution = 'Removed'
    $testData.findings[0].validation.rationale = 'Invalid synthetic combination.'
    Write-Json $inputPath $testData
    Assert-CommandFailure 'confirmed finding cannot be removed' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)
    $testData.findings[0].validation.resolution = 'Accepted'
    $testData.findings[0].validation.rationale = ''

    $testData.findings[1].validation.disposition = 'PartiallyConfirmed'
    $testData.findings[1].validation.resolution = 'Adjusted'
    $testData.findings[1].validation.adjustedSeverity = 'Low'
    $testData.findings[1].validation.rationale = 'Synthetic validation adjustment.'
    $testData.themes = $savedThemes
    $testData.chains = $savedChains
    $testData.findings += [ordered]@{
        findingId = 'SEC-003'
        title = 'Synthetic disconnected finding'
        severity = 'Medium'
        classification = 'Confirmed'
        components = @('api')
        domains = @('Authorization')
        validation = [ordered]@{
            disposition = 'Confirmed'
            resolution = 'Accepted'
        }
    }
    $testData.chains[0].sourceFindingIds = @('SEC-001', 'SEC-002', 'SEC-003')
    Write-Json $inputPath $testData
    Assert-CommandFailure 'disconnected chain source' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)

    $testData.chains[0].sourceFindingIds = @('SEC-001', 'SEC-002')
    $testData.chains[0].edges[0].from = 'SEC-002'
    $testData.chains[0].edges[0].to = 'SEC-001'
    Write-Json $inputPath $testData
    Assert-CommandFailure 'reversed chain edge' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)

    $testData.chains[0].edges[0].from = 'SEC-001'
    $testData.chains[0].edges[0].to = 'SEC-002'
    $testData.chains[0].edges += [ordered]@{
        from = 'SEC-001'
        to = 'SEC-002'
        type = 'contributes-to'
        evidenceRefs = @('EV-001')
    }
    Write-Json $inputPath $testData
    Assert-CommandFailure 'duplicate chain edge' $synthesisScript @(
        '-InputPath', $inputPath,
        '-OutputPath', $outputPath)

    $ciRoot = Join-Path $tempRoot 'ci'
    $workflowPath = Join-Path $ciRoot '.github\workflows\ci.yml'
    [System.IO.Directory]::CreateDirectory(
        (Split-Path -Parent $workflowPath)) | Out-Null
    [System.IO.File]::WriteAllText($workflowPath, @'
name: CI
jobs:
  test:
    steps:
      - name: Collect coverage
        run: dotnet test --collect:"XPlat Code Coverage"
      - name: Audit PHP dependencies
        run: composer audit --locked
      - name: Verify Code Coverage Threshold
        run: Write-Output "Code coverage verified successfully; threshold documented only."
'@, $utf8)
    & git -C $ciRoot init --quiet
    if ($LASTEXITCODE -ne 0) {
        throw 'Unable to initialize CI scanner test repository.'
    }
    & git -C $ciRoot add .github/workflows/ci.yml
    if ($LASTEXITCODE -ne 0) {
        throw 'Unable to stage CI scanner test workflow.'
    }
    [System.IO.File]::WriteAllText(
        (Join-Path $ciRoot '.github\workflows\untracked.yml'),
        "steps:`n  - run: semgrep --config auto",
        $utf8)
    $ciOutput = Join-Path $tempRoot 'ci-gates.json'
    & $ciScanner -RepoRoot $ciRoot -OutputPath $ciOutput | Out-Null
    $ciResult = [System.IO.File]::ReadAllText($ciOutput) | ConvertFrom-Json
    if (-not $ciResult.gates.coverageCollection.candidateObserved -or
        -not $ciResult.gates.sca.candidateObserved -or
        $ciResult.gates.coverageEnforcement.candidateObserved -or
        $ciResult.gates.sast.candidateObserved -or
        $ciResult.gates.coverageCollection.scope -ne 'TrackedPipelineFiles' -or
        @($ciResult.inspectedFiles).Count -ne 1 -or
        @($ciResult.candidates.noOpCoverage).Count -ne 1) {
        throw "CI gate candidate scan mismatch: collection=$($ciResult.gates.coverageCollection.candidateObserved), sca=$($ciResult.gates.sca.candidateObserved), enforcement=$($ciResult.gates.coverageEnforcement.candidateObserved), sast=$($ciResult.gates.sast.candidateObserved), scope=$($ciResult.gates.coverageCollection.scope), files=$(@($ciResult.inspectedFiles).Count), candidates=$(@($ciResult.candidates.noOpCoverage).Count)."
    }

    Write-Output 'Crow security synthesis tests passed.'
}
finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}

exit 0
