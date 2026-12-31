$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

# Static tests of this starter's deliberately bounded layout, not a YAML parser,
# Azure expression evaluator, provider check or execution of authored steps.
$templatePath = Join-Path $PSScriptRoot '..\templates\azure-release.yml.template'
$template = [System.IO.File]::ReadAllText($templatePath).Replace("`r`n", "`n")
$lockedNames = @(
    'reviewPool', 'migrationPool', 'deploymentPool',
    'migrationEnvironment', 'deploymentEnvironment',
    'producerProject', 'producerPipeline'
)

function Get-ParameterBlock {
    param([string]$Text)

    $Text = $Text.Replace("`r`n", "`n")
    $section = [regex]::Match($Text, '(?ms)^parameters:\n(.*?)^stages:').Groups[1].Value
    $blocks = @{}
    foreach ($entry in [regex]::Matches($section, '(?ms)^- name: (\w+)\n(.*?)(?=^- name: |\z)')) {
        $name = $entry.Groups[1].Value
        if ($blocks.ContainsKey($name)) { throw "Duplicate parameter: $name" }
        $blocks[$name] = $entry.Groups[2].Value
    }
    return $blocks
}

function Get-LockedValue {
    param([string]$Block)

    $default = [regex]::Match($Block, '(?m)^  default: ([^\n]+)$').Groups[1].Value.Trim()
    $allowed = [regex]::Match($Block, '(?m)^  values: \[([^\]\n]+)\]$').Groups[1].Value.Trim()
    # Only one literal is accepted, not macros, expressions or a wider list.
    $literalPattern = '^[A-Za-z0-9_][A-Za-z0-9_ ./-]*$'
    if ($Block -notmatch '(?m)^  type: string$' -or
        $default -notmatch $literalPattern -or $allowed -cne $default) {
        return $null
    }
    return $default
}

function Get-ContractError {
    param([string]$Text)

    $Text = $Text.Replace("`r`n", "`n")
    $errors = [System.Collections.Generic.List[string]]::new()
    $blocks = Get-ParameterBlock -Text $Text
    foreach ($name in $lockedNames) {
        if (-not $blocks.ContainsKey($name) -or
            $null -eq (Get-LockedValue -Block $blocks[$name])) {
            $errors.Add("Lock:$name")
        }
    }
    foreach ($name in $blocks.Keys) {
        if ($name -notin ($lockedNames + @(
                    'releaseEvidenceConfirmed', 'producerRun', 'artifactName', 'schemaChange', 'schemaEvidence')) -or
            $blocks[$name] -notmatch '(?m)^  type: (string|boolean)$') {
            $errors.Add('ExecutableQueueInput')
        }
    }
    $stages = @{}
    $stageMatches = @([regex]::Matches($Text, '(?ms)^- stage: (\w+)\n(.*?)(?=^- stage: |\z)'))
    foreach ($stage in $stageMatches) { $stages[$stage.Groups[1].Value] = $stage.Groups[2].Value }
    if (($stageMatches | ForEach-Object { $_.Groups[1].Value }) -join ',' -cne
        'ReleaseEvidence,Migration,ApplicationDeployment') {
        $errors.Add('StageOrder')
    }
    $review = [string]$stages['ReleaseEvidence']
    $migration = [string]$stages['Migration']
    $application = [string]$stages['ApplicationDeployment']
    # Match the complete predicate and its failing body, not isolated keywords.
    $guards = @{
        ReviewPool = "or(eq(parameters.reviewPool, ''), startsWith(parameters.reviewPool, 'REQUIRED_'))"
        Schema = "or(eq(parameters.releaseEvidenceConfirmed, false), eq(parameters.schemaChange, 'unknown'), eq(parameters.schemaEvidence, ''), startsWith(parameters.schemaEvidence, 'REQUIRED_'))"
    }
    $guardMatches = @([regex]::Matches(
            $review, '(?ms)^    - \$\{\{ if ([^\n]+) \}\}:\n(.*?)(?=^    - |\z)'))
    foreach ($name in $guards.Keys) {
        $matching = @($guardMatches | Where-Object {
                $_.Groups[1].Value -ceq $guards[$name] -and
                $_.Groups[2].Value -match '(?m)^          exit 1$' -and
                $_.Groups[2].Value.Contains('##vso[task.logissue type=error]')
            })
        if ($matching.Count -ne 1) { $errors.Add("Guard:$name") }
    }
    if (-not $blocks.ContainsKey('schemaChange') -or
        $blocks['schemaChange'] -notmatch '(?m)^  default: unknown$' -or
        $blocks['schemaChange'] -notmatch "(?m)^  values: \['yes', 'no', unknown\]$") {
        $errors.Add('SchemaClassification')
    }
    $expectedMigration = @'
and(succeeded(), eq(dependencies.ReleaseEvidence.result, 'Succeeded'), eq('${{ parameters.schemaChange }}', 'yes'))
'@
    $expectedApplication = @'
and(not(canceled()), eq(dependencies.ReleaseEvidence.result, 'Succeeded'), or(and(eq('${{ parameters.schemaChange }}', 'yes'), eq(dependencies.Migration.result, 'Succeeded')), and(eq('${{ parameters.schemaChange }}', 'no'), eq(dependencies.Migration.result, 'Skipped'))))
'@
    foreach ($pair in @(
            @($migration, $expectedMigration, 'MigrationCondition'),
            @($application, $expectedApplication, 'ApplicationCondition')
        )) {
        $actual = [regex]::Match($pair[0], '(?m)^  condition: ([^\n]+)$').Groups[1].Value
        if ($actual -cne $pair[1].Trim()) { $errors.Add($pair[2]) }
    }
    if ($migration -notmatch '(?m)^  dependsOn: ReleaseEvidence$' -or
        $application -notmatch '(?m)^  dependsOn: \[ReleaseEvidence, Migration\]$') {
        $errors.Add('Dependencies')
    }
    $bindings = @(
        @($review, 'name', 'reviewPool'),
        @($migration, 'name', 'migrationPool'),
        @($migration, 'environment', 'migrationEnvironment'),
        @($application, 'name', 'deploymentPool'),
        @($application, 'environment', 'deploymentEnvironment')
    )
    foreach ($binding in $bindings) {
        $pattern = '(?m)^\s+' + $binding[1] + ': \$\{\{ parameters\.' + $binding[2] + ' \}\}$'
        if ($binding[0] -notmatch $pattern) { $errors.Add("Binding:$($binding[2])") }
    }
    foreach ($stage in @($migration, $application)) {
        foreach ($line in @(
                '- task: DownloadBuildArtifacts@0', 'buildType: specific',
                'project: ${{ parameters.producerProject }}', 'pipeline: ${{ parameters.producerPipeline }}',
                'specificBuildWithTriggering: false', 'buildVersionToDownload: specific',
                'buildId: ${{ parameters.producerRun }}', 'artifactName: ${{ parameters.artifactName }}'
            )) {
            if ($stage -notmatch ('(?m)^\s+' + [regex]::Escape($line) + '$')) {
                $errors.Add('ArtifactBinding')
            }
        }
    }
    foreach ($name in @('migrationSteps', 'deploymentSteps', 'verificationSteps')) {
        $pattern = '(?ms)^          # BEGIN authored ' + $name +
            '\n(.*?)^          # END authored ' + $name + '$'
        $body = [regex]::Match($Text, $pattern).Groups[1].Value
        if ($body -notmatch '(?m)^          - script: \|$' -or
            $body -notmatch '(?m)^              exit 1$' -or
            -not $body.Contains('##vso[task.logissue type=error]')) {
            $errors.Add("FailClosed:$name")
        }
        if ($Text.Contains('${{ parameters.' + $name + ' }}')) { $errors.Add('ExecutableQueueInput') }
    }
    if ($application.IndexOf('# BEGIN authored deploymentSteps') -ge
        $application.IndexOf('# BEGIN authored verificationSteps') -or
        $migration.IndexOf('- task: DownloadBuildArtifacts@0') -ge
        $migration.IndexOf('# BEGIN authored migrationSteps')) {
        $errors.Add('StepOrder')
    }
    return $errors.ToArray()
}

function Assert-RejectedMutation {
    param([string]$Text, [string]$ExpectedError, [string]$Scenario)

    if ($Text -ceq $template) { throw "Mutation did not change the template: $Scenario" }
    $errors = @(Get-ContractError -Text $Text)
    if ($ExpectedError -notin $errors) {
        throw "$Scenario was not rejected as $ExpectedError. Errors: $($errors -join ', ')"
    }
}

$errors = @(Get-ContractError -Text $template)
if ($errors.Count -ne 0) { throw "Starter contract failed: $($errors -join ', ')" }
Write-Information 'Passed: starter locks, bindings, fail-closed blocks and ordered schema gates' -InformationAction Continue

$blocks = Get-ParameterBlock -Text $template
foreach ($name in $lockedNames) {
    $value = Get-LockedValue -Block $blocks[$name]
    $valuesLine = "  values: [$value]`n"
    $unlockedBlock = $blocks[$name].Replace($valuesLine, '')
    Assert-RejectedMutation -Text ($template.Replace($blocks[$name], $unlockedBlock)) `
        -ExpectedError "Lock:$name" -Scenario "Original unconstrained queue override for $name"
    $widenedBlock = $blocks[$name].Replace($valuesLine, "  values: [$value, weaker-resource]`n")
    Assert-RejectedMutation -Text ($template.Replace($blocks[$name], $widenedBlock)) `
        -ExpectedError "Lock:$name" -Scenario "Weaker allowed queue override for $name"
    # A reviewed source edit changes the default AND its sole allowed value.
    $configured = $blocks[$name].Replace($value, 'reviewed-synthetic-binding')
    if ((Get-LockedValue -Block $configured) -cne 'reviewed-synthetic-binding') {
        throw "A matching authored literal lock was not recognized for $name."
    }
}
Write-Information 'Passed: all seven original/widened overrides rejected; authored replacement locks accepted' -InformationAction Continue

$executableInput = @'
- name: migrationSteps
  type: stepList
  default: []

'@
Assert-RejectedMutation -Text ($template.Replace('stages:', $executableInput + 'stages:')) `
    -ExpectedError 'ExecutableQueueInput' -Scenario 'Arbitrary queue-supplied executable steps'
Assert-RejectedMutation -Text ($template.Replace("eq(parameters.schemaChange, 'unknown')", "eq(parameters.schemaChange, 'no')")) `
    -ExpectedError 'Guard:Schema' -Scenario 'Unknown-schema failure removed'
Assert-RejectedMutation -Text ($template.Replace("eq(parameters.schemaEvidence, ''), ", '')) `
    -ExpectedError 'Guard:Schema' -Scenario 'Blank schema evidence accepted'
Assert-RejectedMutation -Text ($template.Replace("startsWith(parameters.reviewPool, 'REQUIRED_')", 'false')) `
    -ExpectedError 'Guard:ReviewPool' -Scenario 'Review-pool placeholder accepted'
Write-Information 'Passed: executable queue inputs, unknown/unevidenced schema and review-pool guard regressions rejected' -InformationAction Continue

Assert-RejectedMutation -Text ($template.Replace("eq(dependencies.Migration.result, 'Succeeded')", "eq(dependencies.Migration.result, 'SucceededWithIssues')")) `
    -ExpectedError 'ApplicationCondition' -Scenario 'Partially successful migration promotes application'
Assert-RejectedMutation -Text ($template.Replace("eq('`${{ parameters.schemaChange }}', 'no')", "eq('`${{ parameters.schemaChange }}', 'unknown')")) `
    -ExpectedError 'ApplicationCondition' -Scenario 'Unknown classification bypasses migration'
Assert-RejectedMutation -Text ($template.Replace('dependsOn: [ReleaseEvidence, Migration]', 'dependsOn: [ReleaseEvidence]')) `
    -ExpectedError 'Dependencies' -Scenario 'Application no longer depends on migration'
$reordered = $template.Replace('# BEGIN authored deploymentSteps', '# BEGIN authored temporarySteps').
    Replace('# BEGIN authored verificationSteps', '# BEGIN authored deploymentSteps').
    Replace('# BEGIN authored temporarySteps', '# BEGIN authored verificationSteps')
Assert-RejectedMutation -Text $reordered -ExpectedError 'StepOrder' -Scenario 'Verification precedes application rollout'
Assert-RejectedMutation -Text ($template.Replace("              exit 1`n", "              echo no-failure`n")) `
    -ExpectedError 'FailClosed:migrationSteps' -Scenario 'Missing authored steps silently succeed'
Write-Information 'Passed: migration success/no-schema dependencies, verification order and failure defaults regressions rejected' -InformationAction Continue
exit 0
