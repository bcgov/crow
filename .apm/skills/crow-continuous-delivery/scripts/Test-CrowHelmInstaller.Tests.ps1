[CmdletBinding()]
param()

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

$tokens = $null
$parseErrors = $null
$installer = [Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $PSScriptRoot 'Install-CrowHelm.ps1'), [ref]$tokens, [ref]$parseErrors)
Assert-True ($parseErrors.Count -eq 0) 'Installer parsing failed.'
$lookup = @($installer.FindAll({
            param($node)
            $node -is [Management.Automation.Language.AssignmentStatementAst] -and
            $node.Left -is [Management.Automation.Language.VariableExpressionAst] -and
            $node.Left.VariablePath.UserPath -ceq 'tar'
        }, $true))
Assert-True ($lookup.Count -eq 1) 'Expected one archive-tool lookup.'
$block = $lookup[0].Parent
Assert-True ($block -is [Management.Automation.Language.StatementBlockAst]) 'Extraction block missing.'
# Exercise the actual extraction branch with mocked native boundaries only.
# Never run the installer, download an archive or invoke an external tool here.
$extract = [scriptblock]::Create(
    ($block.Statements.Extent.Text -join "`n").Replace('Get-Command', 'Get-CrowTarCommandFixture'))

function Get-CrowTarCommandFixture {
    [CmdletBinding()]
    param([string]$Name, [string]$CommandType)
    Assert-True ($Name -ceq 'tar' -and $CommandType -ceq 'Application') 'Unexpected tool lookup.'
    foreach ($source in $script:TarSources) { [pscustomobject]@{ Source = $source } }
}

function Invoke-CrowFirstTarFixture {
    $script:TarArguments = @($args)
    $script:LASTEXITCODE = $script:ExtractionExit
}

function Invoke-CrowSecondTarFixture {
    throw 'The second archive tool must never be invoked.'
}

$script:archive = 'SYNTHETIC_ARCHIVE'
$script:directory = 'SYNTHETIC_DESTINATION'
$script:ExtractionExit = 0
$script:TarArguments = @()
$script:TarSources = @('Invoke-CrowFirstTarFixture', 'Invoke-CrowSecondTarFixture')
. $extract
Assert-True ($tar.Source -is [string]) 'Extraction requires a single executable path.'
Assert-True (($script:TarArguments -join '|') -ceq '-xzf|SYNTHETIC_ARCHIVE|-C|SYNTHETIC_DESTINATION') 'Extraction arguments changed.'

$script:ExtractionExit = 1
$failure = $null
try { . $extract } catch { $failure = $_.Exception.Message }
Assert-True ($failure -ceq 'Helm archive extraction failed.') 'Native extraction failure was not propagated.'

Write-Output 'Helm extraction selects one tool from duplicate matches and propagates failure. Offline mocks only.'
exit 0
