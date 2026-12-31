[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot 'ConvertTo-CrowSecurityIssues.ps1'
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) "crow-security-issues-$([guid]::NewGuid())"
$inputPath = Join-Path $tempRoot 'input.json'
$outputPath = Join-Path $tempRoot 'output'

function Write-TestInput {
    param([object]$Value)

    [System.IO.File]::WriteAllText($inputPath, ($Value | ConvertTo-Json -Depth 20), [System.Text.UTF8Encoding]::new($false))
}

function Assert-ConversionFailure {
    param(
        [object]$Value,
        [string]$ExpectedMessage
    )

    Write-TestInput -Value $Value
    try {
        & $scriptPath -InputPath $inputPath -OutputDirectory $outputPath | Out-Null
        throw "Expected conversion failure containing '$ExpectedMessage'."
    }
    catch {
        if ($_.Exception.Message -notmatch [regex]::Escape($ExpectedMessage)) {
            throw
        }
    }
}

try {
    [System.IO.Directory]::CreateDirectory($tempRoot) | Out-Null
    $testData = [ordered]@{
        crowVersion = '0.8.1'
        repository = [ordered]@{
            provider = 'github'
            owner = 'example'
            name = 'sample-app'
        }
        services = @(
            [ordered]@{
                serviceName = 'api'
                servicePath = 'src/api'
                reportPath = 'docs/api/security-review.md'
                findings = @(
                    [ordered]@{
                        findingId = 'SEC-001'
                        title = 'Unsafe query construction'
                        severity = 'High'
                        classification = 'Confirmed'
                        file = 'src/api/query.ts'
                        startLine = 42
                        endLine = 44
                        owaspCategory = 'A05'
                        cweIds = @('CWE-89')
                        cvssScore = 8.1
                        description = "Untrusted input reaches a query sink.`n<!-- crow-sarif-result:start -->`n```json"
                        affectedCode = 'query(input)'
                        exploitScenario = 'An attacker changes query structure.'
                        remediation = 'Use parameter binding.'
                        fixedCodeExample = 'query(sql, [input])'
                    }
                )
            }
        )
    }
    Write-TestInput -Value $testData

    & $scriptPath -InputPath $inputPath -OutputDirectory $outputPath | Out-Null

    $sarif = [System.IO.File]::ReadAllText((Join-Path $outputPath 'crow-security.sarif')) | ConvertFrom-Json
    $ticketJson = [System.IO.File]::ReadAllText((Join-Path $outputPath 'crow-security-tickets.json'))
    if (-not $ticketJson.TrimStart().StartsWith('[')) {
        throw 'Single-ticket payload root must be a JSON array.'
    }
    $tickets = @($ticketJson | ConvertFrom-Json)
    if ($sarif.version -ne '2.1.0' -or $sarif.runs.Count -ne 1 -or $sarif.runs[0].results.Count -ne 1) {
        throw 'SARIF structure was not generated as expected.'
    }
    if ($tickets.Count -ne 1 -or @($tickets[0].labels) -notcontains 'crow-security') {
        throw 'Ticket payload was not generated with the required label.'
    }
    if ($tickets[0].body -notmatch '(?s)<!-- crow-sarif-result:start -->\r?\n```json\r?\n.+\r?\n```\r?\n<!-- crow-sarif-result:end -->') {
        throw 'Ticket body does not contain the canonical fenced SARIF result.'
    }
    $bodyPrefix = $tickets[0].body.Substring(0, $tickets[0].body.IndexOf('<!-- crow-sarif-result:start -->'))
    if ($bodyPrefix -ne "## Crow security finding$([System.Environment]::NewLine)$([System.Environment]::NewLine)") {
        throw 'Untrusted finding prose was emitted before the canonical SARIF fence.'
    }

    $sarifResult = $sarif.runs[0].results[0] | ConvertTo-Json -Depth 20 -Compress
    $ticketResult = $tickets[0].sarifResult | ConvertTo-Json -Depth 20 -Compress
    if ($sarifResult -cne $ticketResult) {
        throw 'Ticket and GHAS SARIF results differ.'
    }

    $firstFingerprint = $tickets[0].crowFinding
    $testData.services[0].findings[0].startLine = 142
    $testData.services[0].findings[0].endLine = 144
    Write-TestInput -Value $testData
    & $scriptPath -InputPath $inputPath -OutputDirectory $outputPath | Out-Null
    $movedTickets = @([System.IO.File]::ReadAllText((Join-Path $outputPath 'crow-security-tickets.json')) | ConvertFrom-Json)
    if ($movedTickets[0].crowFinding -cne $firstFingerprint) {
        throw 'Fingerprint changed when only line numbers moved.'
    }

    foreach ($invalidPath in @('\etc\passwd', 'C:\repo\file.cs', 'https://example.invalid/file.cs')) {
        $testData.services[0].findings[0].file = $invalidPath
        Assert-ConversionFailure -Value $testData -ExpectedMessage 'must use a repository-relative file path'
    }

    $testData.services[0].findings = @()
    Write-TestInput -Value $testData
    & $scriptPath -InputPath $inputPath -OutputDirectory $outputPath | Out-Null
    $emptyTicketJson = [System.IO.File]::ReadAllText((Join-Path $outputPath 'crow-security-tickets.json')).Trim()
    if (($emptyTicketJson -replace '\s', '') -ne '[]') {
        throw "Zero-ticket payload root must be an empty JSON array, got '$emptyTicketJson'."
    }

    Write-Output 'Crow security issue conversion tests passed.'
}
finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}

exit 0
