[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$RepoRoot,

    [Parameter(Mandatory)]
    [string]$MarkdownPath,

    [Parameter(Mandatory)]
    [string]$OutputPath,

    [string]$JsonOutputPath,

    [string]$MermaidCliPath,

    [switch]$Check
)

$ErrorActionPreference = 'Stop'
$businessRulesRoot = Join-Path $PSScriptRoot '..\..\crow-business-rules'
Import-Module (Join-Path $businessRulesRoot 'scripts\CrowBusinessRules.psm1') -Force
$mermaidConfigPath = (Resolve-Path -LiteralPath (
    Join-Path $businessRulesRoot 'assets\mermaid-config.json')).Path
$root = (Resolve-Path -LiteralPath $RepoRoot).Path
$markdownFile = (Resolve-Path -LiteralPath $MarkdownPath).Path
$expectedMarkdownPath = [System.IO.Path]::GetFullPath(
    (Join-Path $root 'docs\solution-architecture.md'))
$expectedOutputPath = [System.IO.Path]::GetFullPath(
    (Join-Path $root 'docs\solution-architecture.html'))
$expectedJsonPath = [System.IO.Path]::GetFullPath(
    (Join-Path $root 'docs\solution-architecture-data.json'))
$comparison = if ([System.IO.Path]::DirectorySeparatorChar -eq '\') {
    [System.StringComparison]::OrdinalIgnoreCase
}
else {
    [System.StringComparison]::Ordinal
}

if (-not $markdownFile.Equals($expectedMarkdownPath, $comparison)) {
    throw "MarkdownPath must resolve to $expectedMarkdownPath."
}
if (-not [System.IO.Path]::GetFullPath($OutputPath).Equals($expectedOutputPath, $comparison)) {
    throw "OutputPath must resolve to $expectedOutputPath."
}
if (
    $JsonOutputPath -and
    -not [System.IO.Path]::GetFullPath($JsonOutputPath).Equals($expectedJsonPath, $comparison)
) {
    throw "JsonOutputPath must resolve to $expectedJsonPath."
}

$writePaths = @($expectedOutputPath)
if ($JsonOutputPath) {
    $writePaths += $expectedJsonPath
}
foreach ($writePath in $writePaths) {
    $candidate = $writePath
    while ($candidate.StartsWith($root, $comparison)) {
        if (Test-Path -LiteralPath $candidate) {
            $item = Get-Item -LiteralPath $candidate -Force
            if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
                throw "Solution architecture output traverses a symbolic link or junction: $($item.FullName)"
            }
        }
        if ($candidate -eq $root) {
            break
        }
        $candidate = Split-Path -Parent $candidate
    }
}

$templatePath = Join-Path $PSScriptRoot '..\templates\solution-architecture-template.html'
$template = [System.IO.File]::ReadAllText((Resolve-Path -LiteralPath $templatePath).Path)
$markdown = [System.IO.File]::ReadAllText($markdownFile)
$markdownBytes = [System.IO.File]::ReadAllBytes($markdownFile)
$sourceHash = [System.BitConverter]::ToString(
    [System.Security.Cryptography.SHA256]::Create().ComputeHash($markdownBytes)
).Replace('-', '').ToLowerInvariant()
$utf8 = [System.Text.UTF8Encoding]::new($false)

function ConvertTo-HtmlText {
    param([AllowEmptyString()][string]$Value)
    return [System.Net.WebUtility]::HtmlEncode($Value)
}

function ConvertTo-Slug {
    param([string]$Value)
    $slug = $Value.ToLowerInvariant() -replace '[^a-z0-9]+', '-'
    return $slug.Trim('-')
}

function Convert-InlineMarkdown {
    param([AllowEmptyString()][string]$Value)
    $encoded = ConvertTo-HtmlText $Value
    $encoded = [regex]::Replace(
        $encoded,
        '`([^`]+)`',
        '<code>$1</code>')
    $encoded = [regex]::Replace(
        $encoded,
        '\[([^\]]+)\]\((https://[^)\s]+)\)',
        '<a href="$2" rel="noopener noreferrer">$1</a>')
    return $encoded
}

function Convert-MarkdownFragment {
    param(
        [AllowEmptyString()][string]$Value,
        [string]$SectionId,
        [string]$Heading,
        [string]$CliPath
    )

    $lines = $Value -split "\r?\n"
    $builder = [System.Text.StringBuilder]::new()
    $paragraph = [System.Collections.Generic.List[string]]::new()
    $listType = $null
    $inCode = $false
    $codeLanguage = ''
    $codeLines = [System.Collections.Generic.List[string]]::new()
    $diagramIndex = 0

    function Complete-Paragraph {
        if ($paragraph.Count -gt 0) {
            [void]$builder.Append('<p>')
            [void]$builder.Append((Convert-InlineMarkdown ($paragraph -join ' ')))
            [void]$builder.AppendLine('</p>')
            $paragraph.Clear()
        }
    }

    function Close-List {
        if ($listType) {
            [void]$builder.AppendLine("</$listType>")
            Set-Variable -Name listType -Scope 1 -Value $null
        }
    }

    $index = 0
    while ($index -lt $lines.Count) {
        $line = $lines[$index]

        if ($line -match '^```(.*)$') {
            Complete-Paragraph
            Close-List
            if (-not $inCode) {
                $inCode = $true
                $codeLanguage = $Matches[1].Trim()
                $codeLines.Clear()
            }
            else {
                if ($codeLanguage -eq 'mermaid') {
                    $diagramIndex++
                    $diagramId = "sa-$SectionId-$diagramIndex"
                    $diagramSource = $codeLines -join "`n"
                    $alternative = Convert-DiagramTextAlternative -Source $diagramSource -DiagramId $diagramId
                    $svg = Convert-MermaidDiagram -Source $diagramSource `
                        -DiagramId $diagramId -RequestedCliPath $CliPath
                    [void]$builder.AppendLine('<figure class="flow-view">')
                    [void]$builder.AppendLine($svg)
                    [void]$builder.AppendLine(
                        '<details><summary>Text alternative</summary>' +
                        "<div id=`"$diagramId-description`">$alternative</div></details>")
                    [void]$builder.AppendLine(
                        "<figcaption id=`"$diagramId-caption`">" +
                        (ConvertTo-HtmlText "Architecture diagram $diagramIndex for $Heading. Source is available below.") +
                        '</figcaption>')
                    [void]$builder.AppendLine('</figure>')
                }
                $languageClass = ' class="language-' + (ConvertTo-HtmlText $codeLanguage) + '"'
                [void]$builder.AppendLine('<details><summary>Diagram or code source</summary>')
                [void]$builder.Append("<pre><code$languageClass>")
                [void]$builder.Append((ConvertTo-HtmlText ($codeLines -join "`n")))
                [void]$builder.AppendLine('</code></pre>')
                [void]$builder.AppendLine('</details>')
                $inCode = $false
            }
            $index++
            continue
        }

        if ($inCode) {
            $codeLines.Add($line)
            $index++
            continue
        }

        if (
            $line -match '^\s*\|' -and
            ($index + 1) -lt $lines.Count -and
            $lines[$index + 1] -match '^\s*\|(?:\s*:?-+:?\s*\|)+\s*$'
        ) {
            Complete-Paragraph
            Close-List
            $headers = @($line.Trim().Trim('|').Split('|') | ForEach-Object { $_.Trim() })
            $index += 2
            $rows = [System.Collections.Generic.List[object]]::new()
            while ($index -lt $lines.Count -and $lines[$index] -match '^\s*\|') {
                $rows.Add(@($lines[$index].Trim().Trim('|').Split('|') | ForEach-Object { $_.Trim() }))
                $index++
            }
            [void]$builder.AppendLine('<div class="table-wrap"><table><thead><tr>')
            foreach ($header in $headers) {
                [void]$builder.Append('<th scope="col">')
                [void]$builder.Append((Convert-InlineMarkdown $header))
                [void]$builder.AppendLine('</th>')
            }
            [void]$builder.AppendLine('</tr></thead><tbody>')
            foreach ($row in $rows) {
                [void]$builder.AppendLine('<tr>')
                foreach ($cell in $row) {
                    [void]$builder.Append('<td>')
                    [void]$builder.Append((Convert-InlineMarkdown $cell))
                    [void]$builder.AppendLine('</td>')
                }
                [void]$builder.AppendLine('</tr>')
            }
            [void]$builder.AppendLine('</tbody></table></div>')
            continue
        }

        if ($line -match '^###\s+(.+)$') {
            Complete-Paragraph
            Close-List
            [void]$builder.Append('<h3>')
            [void]$builder.Append((Convert-InlineMarkdown $Matches[1]))
            [void]$builder.AppendLine('</h3>')
        }
        elseif ($line -match '^\s*[-*]\s+(.+)$') {
            Complete-Paragraph
            if ($listType -ne 'ul') {
                Close-List
                $listType = 'ul'
                [void]$builder.AppendLine('<ul>')
            }
            [void]$builder.Append('<li>')
            [void]$builder.Append((Convert-InlineMarkdown $Matches[1]))
            [void]$builder.AppendLine('</li>')
        }
        elseif ($line -match '^\s*\d+\.\s+(.+)$') {
            Complete-Paragraph
            if ($listType -ne 'ol') {
                Close-List
                $listType = 'ol'
                [void]$builder.AppendLine('<ol class="flow-list">')
            }
            [void]$builder.Append('<li>')
            [void]$builder.Append((Convert-InlineMarkdown $Matches[1]))
            [void]$builder.AppendLine('</li>')
        }
        elseif ([string]::IsNullOrWhiteSpace($line)) {
            Complete-Paragraph
            Close-List
        }
        elseif ($line -notmatch '^<!--' -and $line -notmatch '-->$') {
            $paragraph.Add($line.Trim())
        }

        $index++
    }

    if ($inCode) {
        throw 'Canonical Markdown contains an unclosed code fence.'
    }
    Complete-Paragraph
    Close-List
    return $builder.ToString()
}

function Convert-DiagramTextAlternative {
    param(
        [string]$Source,
        [string]$DiagramId
    )

    $description = [regex]::Match($Source, '(?m)^[ \t]*accDescr:[ \t]*([^\r\n]+)')
    if (-not $description.Success) {
        $description = [regex]::Match($Source, '(?ms)^[ \t]*accDescr[ \t]*\{(.*?)\}')
    }
    if ($description.Success -and -not [string]::IsNullOrWhiteSpace($description.Groups[1].Value)) {
        return '<p>' + (ConvertTo-HtmlText $description.Groups[1].Value.Trim()) + '</p>'
    }

    # Preserve the earlier renderer's readable edge list for existing diagrams
    # that predate Mermaid's authored accessibility descriptions.
    $flowItems = [System.Collections.Generic.List[string]]::new()
    foreach ($line in ($Source -split "\r?\n")) {
        $normalized = $line -replace '-->>|->>|-\.->|==>|-->|->', '-->'
        if ($normalized -notmatch '-->') { continue }
        $parts = $normalized -split '-->', 2
        $from = $parts[0].Trim()
        $to = $parts[1].Trim()
        $interaction = ''
        if ($to -match '^\|([^|]+)\|\s*(.+)$') {
            $interaction = $Matches[1].Trim()
            $to = $Matches[2].Trim()
        }
        elseif ($to -match '^([^:]+):\s*(.+)$') {
            $to = $Matches[1].Trim()
            $interaction = $Matches[2].Trim()
        }
        if ($from -match '^[A-Za-z0-9_-]+\s*[\[\(\{]+(.+?)[\]\)\}]+\s*$') {
            $from = $Matches[1].Trim()
        }
        if ($to -match '^[A-Za-z0-9_-]+\s*[\[\(\{]+(.+?)[\]\)\}]+\s*$') {
            $to = $Matches[1].Trim()
        }
        $interactionHtml = if ($interaction) {
            ' <span>' + (ConvertTo-HtmlText $interaction) + '</span>'
        }
        else { '' }
        $flowItems.Add(
            '<li><strong>' + (ConvertTo-HtmlText $from) + '</strong>' +
            $interactionHtml + ' to <strong>' + (ConvertTo-HtmlText $to) + '</strong></li>')
    }
    if ($flowItems.Count -eq 0) {
        throw "Diagram '$DiagramId' requires an accDescr text alternative when it has no supported flow arrows."
    }
    return '<ol class="flow-list">' + ($flowItems -join "`n") + '</ol>'
}

function Convert-MermaidDiagram {
    param(
        [string]$Source,
        [string]$DiagramId,
        [string]$RequestedCliPath
    )

    $sourceErrors = [System.Collections.Generic.List[string]]::new()
    Test-CrowMermaidSource -Source $Source -Path "Diagram '$DiagramId'" -Errors $sourceErrors
    if ($sourceErrors.Count -gt 0) {
        throw ($sourceErrors -join [Environment]::NewLine)
    }
    $cliPath = Resolve-CrowMermaidCli -RequestedPath $RequestedCliPath
    $temporaryRoot = Join-Path ([System.IO.Path]::GetTempPath()) (
        'crow-solution-mermaid-' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path $temporaryRoot | Out-Null
        $inputPath = Join-Path $temporaryRoot 'diagram.mmd'
        $svgPath = Join-Path $temporaryRoot 'diagram.svg'
        [System.IO.File]::WriteAllText($inputPath, $Source, $utf8)
        Invoke-CrowMermaidCli -CliPath $cliPath -InputPath $inputPath -OutputPath $svgPath `
            -ConfigPath $mermaidConfigPath -SvgId 'graph' -DiagramId $DiagramId
        $svg = [System.IO.File]::ReadAllText($svgPath)
        $svg = [regex]::Replace($svg, '^\s*<\?xml[^>]*\?>\s*', '')
        $svgErrors = [System.Collections.Generic.List[string]]::new()
        Test-CrowRenderedSvg -Svg $svg -Path "Diagram '$DiagramId'" -Errors $svgErrors
        if ($svgErrors.Count -gt 0) {
            throw ("Rendered SVG for diagram '$DiagramId' failed sanitization: " +
                ($svgErrors -join [Environment]::NewLine))
        }
        $svg = ConvertTo-CrowPrefixedSvg -Svg $svg -Prefix "$DiagramId-"
        return (Set-CrowSvgAccessibleName -Svg $svg `
            -LabelledBy "$DiagramId-caption $DiagramId-description").Trim()
    }
    finally {
        if (Test-Path -LiteralPath $temporaryRoot) {
            Remove-Item -LiteralPath $temporaryRoot -Recurse -Force
        }
    }
}

if ($markdown -notmatch '(?m)^#\s+(.+)$') {
    throw 'Canonical Markdown is missing its level-one title.'
}
$documentTitle = $Matches[1].Trim()

$metadata = [System.Collections.Generic.List[string]]::new()
foreach ($label in @('Status', 'Owner', 'Last reviewed')) {
    if ($markdown -match ('(?m)^>\s*' + [regex]::Escape($label) + ':\s*`?([^`\r\n]+)`?\s*$')) {
        $metadata.Add(
            '<span><strong>' +
            (ConvertTo-HtmlText $label) +
            ':</strong> ' +
            (ConvertTo-HtmlText $Matches[1].Trim()) +
            '</span>')
    }
}

$sectionMatches = [regex]::Matches(
    $markdown,
    '(?ms)^##\s+(\d+\.\s+[^\r\n]+)\r?\n(.*?)(?=^##\s+\d+\.|\z)')
if ($sectionMatches.Count -eq 0) {
    throw 'Canonical Markdown does not contain numbered solution architecture sections.'
}

$navigation = [System.Text.StringBuilder]::new()
$sectionsHtml = [System.Text.StringBuilder]::new()
$jsonSections = [System.Collections.Generic.List[object]]::new()
foreach ($match in $sectionMatches) {
    $heading = $match.Groups[1].Value.Trim()
    $body = $match.Groups[2].Value.Trim()
    $id = ConvertTo-Slug $heading
    [void]$navigation.Append(
        '<a href="#' + (ConvertTo-HtmlText $id) + '">' +
        (ConvertTo-HtmlText $heading) + '</a>')

    $class = if ($heading -like '1.*') { ' class="summary"' } else { '' }
    [void]$sectionsHtml.AppendLine("<section id=`"$(ConvertTo-HtmlText $id)`"$class>")
    [void]$sectionsHtml.Append('<h2>')
    [void]$sectionsHtml.Append((ConvertTo-HtmlText $heading))
    [void]$sectionsHtml.AppendLine('</h2>')
    [void]$sectionsHtml.Append((Convert-MarkdownFragment -Value $body -SectionId $id `
        -Heading $heading -CliPath $MermaidCliPath))
    [void]$sectionsHtml.AppendLine('</section>')

    $jsonSections.Add([pscustomobject]@{
        id = $id
        heading = $heading
        markdown = $body
    })
}

$html = $template
$html = $html.Replace('{{MARKDOWN_SHA256}}', $sourceHash)
$html = $html.Replace('{{DOCUMENT_TITLE}}', (ConvertTo-HtmlText $documentTitle))
$html = $html.Replace('{{DOCUMENT_METADATA}}', ($metadata -join ''))
$html = $html.Replace('{{DOCUMENT_NAVIGATION}}', $navigation.ToString())
$html = $html.Replace('{{DOCUMENT_SECTIONS}}', $sectionsHtml.ToString())
$html = $html -replace "\r\n?", "`n"

$outputDirectory = Split-Path -Parent $expectedOutputPath
if (-not (Test-Path -LiteralPath $outputDirectory)) {
    if ($Check) {
        throw "Expected output directory is missing: $outputDirectory"
    }
    New-Item -ItemType Directory -Path $outputDirectory | Out-Null
}

$json = $null
if ($JsonOutputPath) {
    $json = [ordered]@{
        sourceSha256 = $sourceHash
        title = $documentTitle
        sections = $jsonSections
    } | ConvertTo-Json -Depth 5
    $json = $json -replace "\r\n?", "`n"
}

if ($Check) {
    if (-not (Test-Path -LiteralPath $expectedOutputPath -PathType Leaf)) {
        throw "Expected rendered HTML is missing: $expectedOutputPath"
    }
    if ([System.IO.File]::ReadAllText($expectedOutputPath) -cne $html) {
        throw 'Solution architecture HTML does not match the deterministic rendering.'
    }
    if ($JsonOutputPath) {
        if (-not (Test-Path -LiteralPath $expectedJsonPath -PathType Leaf)) {
            throw "Expected rendered JSON is missing: $expectedJsonPath"
        }
        if ([System.IO.File]::ReadAllText($expectedJsonPath) -cne $json) {
            throw 'Solution architecture JSON does not match the deterministic rendering.'
        }
    }
    return
}

[System.IO.File]::WriteAllText(
    $expectedOutputPath,
    $html,
    $utf8)

if ($JsonOutputPath) {
    [System.IO.File]::WriteAllText(
        $expectedJsonPath,
        $json,
        $utf8)
}
