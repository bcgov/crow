[CmdletBinding()]
param(
    [string]$HelmPath = 'helm',
    [string]$EnvironmentDirectory
)

$ErrorActionPreference = 'Stop'
# Expected native failures are assertions, not a process-wide failure state.
if (Test-Path variable:PSNativeCommandUseErrorActionPreference) {
    $PSNativeCommandUseErrorActionPreference = $false
}

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}
function Assert-Match {
    param([string]$Text, [string]$Pattern, [string]$Message)
    Assert-True ($Text -match $Pattern) $Message
}
function Invoke-LocalHelm {
    param([string[]]$Arguments, [switch]$ExpectFailure, [string]$FailurePattern = '.')
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = @(& $script:HelmExecutable @Arguments 2>&1 | ForEach-Object { "$_" }) -join "`n"
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previousPreference }
    if ($ExpectFailure) {
        Assert-True ($code -ne 0) ('Helm unexpectedly accepted: ' + ($Arguments -join ' '))
        Assert-Match $output $FailurePattern ("Helm failed for an unexpected reason (exit $code; expected '$FailurePattern'; arguments: " + ($Arguments -join ' ') + "):`n$output")
    } else {
        Assert-True ($code -eq 0) ("Helm failed ($code): $output")
    }
    return $output
}
function Get-LocalHelmVersion {
    # Version stdout must never be merged with stderr or parsed as diagnostics.
    # Read both pipes concurrently, including on Windows PowerShell 5.1.
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $script:HelmExecutable
    $start.Arguments = 'version --short'
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $start
    try {
        Assert-True ($process.Start()) 'Could not start Helm version check.'
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        $stdout = $stdoutTask.GetAwaiter().GetResult()
        $stderr = $stderrTask.GetAwaiter().GetResult()
        Assert-True ($process.ExitCode -eq 0) ("Helm version failed ($($process.ExitCode)): $stdout`n$stderr")
        if ($stderr.Length -gt 0) { Write-Warning $stderr }
        # Remove only the final line terminator, not extra/ambiguous lines.
        [string[]]$lines = @()
        if ($stdout.Length -gt 0) { $lines = @((($stdout -replace '\r?\n\z', '') -split '\r?\n')) }
        return Confirm-CrowHelmVersion -VersionOutput $lines
    } finally { $process.Dispose() }
}
function Assert-RegularPath {
    param([string]$Path, [switch]$Directory)
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    Assert-True (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) "Links are not accepted: $Path"
    Assert-True ($item.PSIsContainer -eq $Directory.IsPresent) "Unexpected file/directory: $Path"
}
function Assert-Environment {
    param([string]$Path, [string]$SchemaPath = $script:EnvironmentSchema)
    Assert-RegularPath $Path
    Assert-True ((Get-Item -LiteralPath $Path).Length -le 8192) 'Environment JSON exceeds 8192 bytes.'
    $raw = [IO.File]::ReadAllText($Path)
    Assert-True ($raw -notmatch '(?i)REPLACE_|PLACEHOLDER|CHANGEME') "Unresolved placeholder: $Path"
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = @(& node (Join-Path $PSScriptRoot 'update-gitops-image.mjs') validate-environment $Path $SchemaPath 2>&1 | ForEach-Object { "$_" }) -join "`n"
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previousPreference }
    Assert-True ($code -eq 0) "Invalid environment values: $output"
}
function Assert-EnvironmentRender {
    param([string]$Rendered, [object]$Value)
    if ($null -ne $Value.replicaCount) {
        Assert-Match $Rendered ("(?m)^  replicas: " + $Value.replicaCount + '\r?$') 'Environment replica count not consumed.'
    }
    if ($Value.route.enabled) {
        Assert-Match $Rendered ([regex]::Escape('host: "' + $Value.route.host + '"')) 'Environment Route host not consumed.'
    }
    if ($Value.existingSecret) {
        Assert-Match $Rendered ('secretRef:\s+name: "' + [regex]::Escape($Value.existingSecret) + '"') 'Environment secret reference not consumed.'
    }
    $pullSecretBlock = [regex]::Match($Rendered,
        '(?m)^      imagePullSecrets:\r?\n((?:        - name: [^\r\n]+\r?\n)+)').Groups[1].Value
    foreach ($secret in $Value.imagePullSecrets) {
        $pattern = '(?m)^        - name: ("{0}"|''{0}''|{0})\r?$' -f [regex]::Escape($secret.name)
        Assert-Match $pullSecretBlock $pattern 'Environment image-pull secret reference not consumed.'
    }
    foreach ($allocation in @('requests', 'limits')) {
        if ($null -eq $Value.resources.$allocation) { continue }
        $block = [regex]::Match($Rendered, "(?m)^            ${allocation}:\r?`n((?:              [^\r\n]+\r?`n)+)").Groups[1].Value
        foreach ($quantity in $Value.resources.$allocation.PSObject.Properties) {
            Assert-Match $block ([regex]::Escape($quantity.Name + ': "' + $quantity.Value + '"')) 'Environment resource quantity not consumed.'
        }
    }
}
function Get-AdoptedFile {
    param([string]$Path)
    Assert-RegularPath (Split-Path $Path -Parent) -Directory
    Assert-RegularPath $Path -Directory
    $files = @(Get-ChildItem -LiteralPath $Path -Force)
    Assert-True ($files.Count -gt 0) 'No adopted environment files; verification cannot succeed.'
    foreach ($file in $files) {
        Assert-True (@('development.json', 'test.json', 'production.json') -ccontains $file.Name) "Unexpected adopted environment file: $($file.Name)"
        Assert-Environment $file.FullName
        $file
    }
}
function Assert-Rejected {
    param([scriptblock]$Action, [string]$Pattern)
    $failure = $null
    try { $null = & $Action } catch { $failure = $_.Exception.Message }
    Assert-True ($null -ne $failure) 'Negative assertion unexpectedly succeeded.'
    Assert-Match $failure $Pattern 'Negative assertion failed for an unexpected reason.'
}
function Assert-ChartFileSet {
    param([string]$Path, [string[]]$Allowed)
    Assert-RegularPath (Split-Path $Path -Parent) -Directory
    Assert-RegularPath $Path -Directory
    foreach ($file in @(Get-ChildItem -LiteralPath $Path -Force -Recurse)) {
        Assert-True (($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'Chart symlinks are not supported.'
        $relative = $file.FullName.Substring($Path.Length + 1).Replace('\', '/')
        if ($file.PSIsContainer) { Assert-True ($relative -ceq 'templates') "Unexpected chart directory: $relative" }
        else { Assert-True ($Allowed -ccontains $relative) "Unexpected chart file: $relative" }
    }
    foreach ($relative in $Allowed) { Assert-RegularPath (Join-Path $Path $relative) }
}
function New-ConfirmedChart {
    [CmdletBinding(SupportsShouldProcess)]
    param([string]$Name, [string]$Tier, [string]$DataClass)
    $copy = Join-Path $temporary $Name
    if (-not $PSCmdlet.ShouldProcess($copy, 'Create disposable chart fixture')) {
        throw 'Fixture creation is required for offline tests.'
    }
    [void][IO.Directory]::CreateDirectory((Join-Path $copy 'templates'))
    foreach ($relative in $allowed) { Copy-Item -LiteralPath (Join-Path $chart $relative) -Destination (Join-Path $copy $relative) }
    $defaultsPath = Join-Path $copy 'values.yaml'
    $defaults = [IO.File]::ReadAllText($defaultsPath)
    if ($Tier) {
        Assert-True (@('silver', 'gold', 'emerald') -ccontains $Tier) 'Unexpected fixture tier.'
        $defaults = $defaults.Replace('targetTier: REPLACE_WITH_CONFIRMED_TARGET_TIER', "targetTier: $Tier")
    }
    if ($DataClass) {
        Assert-True (@('Low', 'Medium', 'High') -ccontains $DataClass) 'Unexpected fixture DataClass.'
        $defaults = $defaults.Replace('podLabels: {}', "podLabels:`n  DataClass: $DataClass")
    }
    [IO.File]::WriteAllText($defaultsPath, $defaults)
    Assert-ChartFileSet $copy $allowed
    # These are genuine reviewed-default merge fixtures, not --set overrides.
    # Every file except values.yaml remains byte-identical to the source chart.
    foreach ($relative in @($allowed | Where-Object { $_ -cne 'values.yaml' })) {
        $original = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $chart $relative)))
        $copied = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $copy $relative)))
        Assert-True ($original -ceq $copied) "Default-inheritance fixture changed chart file: $relative"
    }
    return $copy
}
function Assert-ValueParity {
    param(
        [hashtable]$Overrides,
        [string]$ChartPath = $chart,
        [switch]$HelperReject,
        [switch]$HelmReject,
        [string]$FailurePattern = '.'
    )
    $value = @{ image = @{ repository = $repository; digest = $digestA } }
    foreach ($key in $Overrides.Keys) { $value[$key] = $Overrides[$key] }
    $path = Join-Path $temporary 'partial-parity.json'
    [IO.File]::WriteAllText($path, ($value | ConvertTo-Json -Depth 20))
    $schemaPath = Join-Path $ChartPath 'values.schema.json'
    if ($HelperReject) { Assert-Rejected { Assert-Environment $path $schemaPath } 'malformed or unrecognized chart setting' }
    else { Assert-Environment $path $schemaPath }
    $null = Invoke-LocalHelm -Arguments @('lint', $ChartPath, '--strict', '-f', $path) -ExpectFailure:$HelmReject -FailurePattern $FailurePattern
    return Invoke-LocalHelm -Arguments @('template', 'synthetic', $ChartPath, '--namespace', 'synthetic', '-f', $path) -ExpectFailure:$HelmReject -FailurePattern $FailurePattern
}

$versionHelper = Join-Path $PSScriptRoot 'CrowHelmVersion.ps1'
Assert-RegularPath $versionHelper
. $versionHelper
try {
    $command = Get-Command $HelmPath -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $script:HelmExecutable = $command.Source
} catch {
    throw 'Helm is required on PATH or via -HelmPath. Tests never install or download tools.'
}
$version = Get-LocalHelmVersion
Write-Output "Using compatible local Helm $version; this is not target-controller compatibility or admission evidence."

$pack = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../resources/openshift'))
$inCrow = Test-Path -LiteralPath (Join-Path $pack 'chart/Chart.yaml')
if ($inCrow) { $chart = Join-Path $pack 'chart' }
else { $chart = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../chart')) }
Assert-RegularPath $chart -Directory
Assert-RegularPath (Split-Path $chart -Parent) -Directory

# Test only this known original chart; no external dependencies, generators,
# post-renderers, plugins, schema downloads, live validation or arbitrary charts.
$allowed = @('Chart.yaml', 'values.yaml', 'values.schema.json', 'templates/_helpers.tpl',
    'templates/deployment.yaml', 'templates/service.yaml', 'templates/serviceaccount.yaml', 'templates/route.yaml')
Assert-ChartFileSet $chart $allowed
$chartMetadata = [IO.File]::ReadAllText((Join-Path $chart 'Chart.yaml'))
Assert-True ($chartMetadata -notmatch '(?m)^dependencies:') 'Chart must remain dependency-free.'
$schema = [IO.File]::ReadAllText((Join-Path $chart 'values.schema.json')) | ConvertFrom-Json
$script:EnvironmentSchema = Join-Path $chart 'values.schema.json'
Assert-True ($schema.properties.image.additionalProperties -eq $false) 'Image schema must reject tag fallbacks.'
$templates = ($allowed | Where-Object { $_ -like 'templates/*' } | ForEach-Object {
    [IO.File]::ReadAllText((Join-Path $chart $_))
}) -join "`n"
Assert-True ($templates -notmatch 'runAsUser|runAsGroup|fsGroup|privileged:\s*true|automountServiceAccountToken:\s*true') 'Unsafe fixed identity or privilege.'
Assert-True ($templates -notmatch 'helm\.sh/hook|argocd\.argoproj\.io/|kind:\s*(Job|Secret|PersistentVolumeClaim)') 'Unexpected application sync resource.'

$temporary = Join-Path ([IO.Path]::GetTempPath()) ('crow-openshift-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($temporary)
try {
    # Keep actual reviewed defaults untouched for adopted-environment checks.
    # Synthetic negatives must not accidentally inherit their DataClass/tier.
    $adoptedChart = $chart
    $chart = New-ConfirmedChart -Name 'synthetic-chart'
    $syntheticDefaultsPath = Join-Path $chart 'values.yaml'
    $syntheticDefaults = [IO.File]::ReadAllText($syntheticDefaultsPath).Replace("`r`n", "`n")
    Assert-Match $syntheticDefaults '(?m)^targetTier: [^\n]+$' 'Original chart targetTier setting missing.'
    Assert-Match $syntheticDefaults '(?ms)^podLabels:.*?\nimage:' 'Original chart podLabels/image sections missing.'
    $syntheticDefaults = $syntheticDefaults -replace '(?m)^targetTier: [^\n]+$', 'targetTier: REPLACE_WITH_CONFIRMED_TARGET_TIER'
    $syntheticDefaults = $syntheticDefaults -replace '(?ms)^podLabels:.*?\nimage:', "podLabels: {}`nimage:"
    # Different reviewed consumer defaults must not change synthetic expectations.
    $resourceDefaultsPattern = '(?ms)^resources:.*?(?=^\S|\z)'
    Assert-Match $syntheticDefaults $resourceDefaultsPattern 'Original chart resources setting missing.'
    $differentDefaults = @{
        requests = @{ cpu = '75m'; memory = '96Mi'; 'ephemeral-storage' = '48Mi' }
        limits = @{ cpu = '400m'; memory = '224Mi'; 'ephemeral-storage' = '112Mi' }
    } | ConvertTo-Json -Depth 3 -Compress
    $syntheticDefaults = $syntheticDefaults -replace $resourceDefaultsPattern, "resources: $differentDefaults`n"
    [IO.File]::WriteAllText($syntheticDefaultsPath, $syntheticDefaults)
    Assert-ChartFileSet $chart $allowed
    $fixture = Join-Path $temporary 'synthetic.json'
    $digestA = 'sha256:' + ('a' * 64)
    $digestB = 'sha256:' + ('b' * 64)
    $repository = 'registry.example.invalid/synthetic/web'
    $json = @{
        targetTier = 'silver'
        image = @{ repository = $repository; digest = $digestA }
        resources = @{
            requests = @{ cpu = '100m'; memory = '128Mi'; 'ephemeral-storage' = '64Mi' }
            limits = @{ cpu = '500m'; memory = '256Mi'; 'ephemeral-storage' = '128Mi' }
        }
    } | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($fixture, $json)
    $null = Invoke-LocalHelm -Arguments @('lint', $chart, '--strict', '-f', $fixture)
    $renderArgs = @('template', 'synthetic', $chart, '--namespace', 'synthetic', '-f', $fixture)
    $rendered = Invoke-LocalHelm -Arguments $renderArgs
    foreach ($pattern in @('kind: Deployment', 'kind: ServiceAccount', 'kind: Service',
        'startupProbe:', 'readinessProbe:', 'livenessProbe:', 'resources:', 'requests:', 'limits:',
        'runAsNonRoot: true', 'type: RuntimeDefault', 'allowPrivilegeEscalation: false',
        'readOnlyRootFilesystem: true', 'drop: \["ALL"\]', 'automountServiceAccountToken: false',
        'serviceAccountName: synthetic', 'targetPort: http')) {
        Assert-Match $rendered $pattern "Required rendered control missing: $pattern"
    }
    Assert-Match $rendered ([regex]::Escape("image: `"$repository@$digestA`"")) 'Digest is not consumed by workload image.'
    Assert-True ($rendered -notmatch 'kind: Route|kind: Job') 'Optional/default sync boundary violated.'
    Assert-True (([regex]::Matches($rendered, 'automountServiceAccountToken: false')).Count -eq 2) 'Both pod and SA must disable token mounting.'
    Assert-Match $rendered '(?s)requests:\s+cpu: "100m"\s+memory: "128Mi"\s+ephemeral-storage: "64Mi"' 'Fixture resource requests not consumed.'
    Assert-Match $rendered '(?s)limits:\s+cpu: "500m"\s+memory: "256Mi"\s+ephemeral-storage: "128Mi"' 'Fixture resource limits not consumed.'
    $storage = Invoke-LocalHelm -Arguments ($renderArgs + @('--set-string', 'resources.requests.ephemeral-storage=32Mi', '--set-string', 'resources.limits.ephemeral-storage=96Mi'))
    Assert-Match $storage '(?s)requests:\s+cpu: "100m"\s+memory: "128Mi"\s+ephemeral-storage: "32Mi"' 'Ephemeral-storage request override not consumed.'
    Assert-Match $storage '(?s)limits:\s+cpu: "500m"\s+memory: "256Mi"\s+ephemeral-storage: "96Mi"' 'Ephemeral-storage limit override not consumed.'
    foreach ($allocation in @('requests', 'limits')) {
        $key = "resources.$allocation.ephemeral-storage"
        $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set', "$key=null")) -ExpectFailure -FailurePattern 'ephemeral-storage'
        foreach ($invalidStorage in @('0Mi', '-1Mi', '100m', '64')) {
            $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set-string', "$key=$invalidStorage")) -ExpectFailure -FailurePattern 'ephemeral-storage'
        }
    }
    $changed = Invoke-LocalHelm -Arguments ($renderArgs + @('--set-string', "image.digest=$digestB"))
    Assert-True ($changed.Contains("$repository@$digestB") -and -not $changed.Contains($digestA)) 'Changed digest did not change actual image.'
    $selectorPattern = '(?s)selector:\s+matchLabels:(.*?)\s+template:'
    $before = [regex]::Match($rendered, $selectorPattern).Groups[1].Value
    $after = [regex]::Match($changed, $selectorPattern).Groups[1].Value
    Assert-True ($before.Length -gt 0 -and $before -ceq $after) 'Digest change mutated stable selectors.'
    Assert-True ($before -notmatch 'digest|chart:|version:') 'Selector contains mutable image/chart identity.'

    # Merged completeness is mandatory Helm work; the helper only checks
    # supplied values. A placeholder tier must not act as a Silver default.
    $defaultRendered = Assert-ValueParity @{ targetTier = 'silver' }
    $null = Assert-ValueParity @{} -HelmReject -FailurePattern 'targetTier'
    $null = Assert-ValueParity @{ targetTier = 'Silver' } -HelperReject -HelmReject -FailurePattern 'targetTier'
    foreach ($tier in @('silver', 'gold')) {
        $empty = Assert-ValueParity @{ targetTier = $tier }
        Assert-True ($empty -ceq $defaultRendered) 'An optional classification/empty map changed default rendering.'
        $explicitEmpty = Assert-ValueParity @{ targetTier = $tier; podLabels = @{} }
        Assert-True ($explicitEmpty -ceq $defaultRendered) 'Explicit empty podLabels changed rendering.'
        $confirmed = New-ConfirmedChart -Name "defaults-$tier" -Tier $tier
        $inherited = Assert-ValueParity @{} -ChartPath $confirmed
        Assert-True ($inherited -ceq $defaultRendered) 'Image-only environment did not inherit reviewed tier from values.yaml.'
    }
    $null = Assert-ValueParity @{ targetTier = 'emerald' } -HelmReject -FailurePattern 'DataClass'
    $null = Assert-ValueParity @{ targetTier = 'emerald'; podLabels = @{} } -HelmReject -FailurePattern 'DataClass'
    foreach ($tier in @('silver', 'gold', 'emerald')) {
        foreach ($invalid in @('', 'low', 'HIGH', 'Restricted', 1, $true)) {
            $null = Assert-ValueParity @{ targetTier = $tier; podLabels = @{ DataClass = $invalid } } -HelperReject -HelmReject -FailurePattern 'DataClass'
        }
    }
    $deploymentPattern = '(?ms)^kind: Deployment\r?\n.*?(?=^---|\z)'
    $podLabelsPattern = '(?m)^      labels:\r?\n((?:        [^\r\n]+\r?\n)+)'
    $emptyDeployment = [regex]::Match($defaultRendered, $deploymentPattern).Value
    $emptyPodLabels = [regex]::Match($emptyDeployment, $podLabelsPattern).Groups[1].Value
    $expectedEmpty = "        app.kubernetes.io/name: crow-stateless`n        app.kubernetes.io/instance: `"synthetic`"`n"
    Assert-True ($emptyPodLabels.Replace("`r`n", "`n") -ceq $expectedEmpty) 'Empty-map pod metadata changed generated labels/whitespace.'
    foreach ($classification in @('Low', 'Medium', 'High')) {
        $metadata = Assert-ValueParity @{ targetTier = 'emerald'; podLabels = @{
            DataClass = $classification; 'example.invalid/team' = 'delivery'; feature = 'true'; empty = ''
        } }
        $deployment = [regex]::Match($metadata, $deploymentPattern).Value
        $podLabels = [regex]::Match($deployment, $podLabelsPattern).Groups[1].Value
        Assert-Match $podLabels ('"DataClass": "' + $classification + '"') 'Emerald classification missing from POD template.'
        Assert-Match $podLabels '"example\.invalid/team": "delivery"' 'Qualified label key/value must be quoted.'
        Assert-Match $podLabels '"feature": "true"' 'Boolean-like label must remain a quoted string.'
        Assert-Match $podLabels '"empty": ""' 'Empty label value must remain a quoted string.'
        $selector = [regex]::Match($metadata, $selectorPattern).Groups[1].Value
        Assert-True ($selector -ceq $before) 'Custom pod labels mutated immutable selectors.'
        $withoutExtras = $deployment -replace '(?m)^        "(DataClass|example\.invalid/team|feature|empty)": [^\r\n]+\r?\n', ''
        Assert-True ($withoutExtras -ceq $emptyDeployment) 'Pod labels changed non-pod metadata or other Deployment content.'
    }
    foreach ($tier in @('silver', 'gold')) {
        $null = Assert-ValueParity @{ targetTier = $tier; podLabels = @{ DataClass = 'High' } }
    }
    $confirmedEmerald = New-ConfirmedChart -Name 'defaults-emerald' -Tier 'emerald' -DataClass 'High'
    $inheritedEmerald = Assert-ValueParity @{} -ChartPath $confirmedEmerald
    Assert-Match $inheritedEmerald '"DataClass": "High"' 'Image-only Emerald environment did not inherit reviewed classification.'
    $inheritedEmpty = Assert-ValueParity @{ podLabels = @{} } -ChartPath $confirmedEmerald
    Assert-True ($inheritedEmpty -ceq $inheritedEmerald) 'Empty podLabels must preserve reviewed shared classification.'
    $classificationDefaults = New-ConfirmedChart -Name 'defaults-classification' -DataClass 'High'
    $explicitEmerald = Assert-ValueParity @{ targetTier = 'emerald' } -ChartPath $classificationDefaults
    Assert-True ($explicitEmerald -ceq $inheritedEmerald) 'Explicit Emerald override must inherit DataClass=High from reviewed values.yaml.'
    $tierOnly = New-ConfirmedChart -Name 'defaults-missing-classification' -Tier 'emerald'
    $null = Assert-ValueParity @{} -ChartPath $tierOnly -HelmReject -FailurePattern 'DataClass'
    $null = Assert-ValueParity @{ podLabels = @{ DataClass = 'High' } } -HelmReject -FailurePattern 'targetTier'
    foreach ($invalidLabels in @('not-a-map', @(), @{ owner = $true }, @{ owner = 1 },
        @{ owner = '-invalid' }, @{ owner = 'not/a/label' }, @{ owner = ('x' * 64) })) {
        $null = Assert-ValueParity @{ targetTier = 'silver'; podLabels = $invalidLabels } -HelperReject -HelmReject -FailurePattern 'podLabels'
    }
    $longPrefix = (('a' * 63), ('b' * 63), ('c' * 63), ('d' * 61)) -join '.'
    $null = Assert-ValueParity @{ targetTier = 'silver'; podLabels = @{ "$longPrefix/N" = ('v' * 63) } }
    foreach ($invalidKey in @('', '-invalid', 'bad key', 'UPPER.invalid/key', 'a//b', ('a' * 64),
        "$($longPrefix)a/key", 'kubernetes.io/owner', 'k8s.io/owner', 'app.kubernetes.io/name',
        'app.kubernetes.io/instance', 'app.kubernetes.io/managed-by', 'helm.sh/chart')) {
        # Helm's propertyNames diagnostic parent path can vary. Require the
        # exact rejected key and validation keyword, not that unstable path.
        $propertyNamePattern = 'invalid propertyName ' + [regex]::Escape("'$invalidKey'")
        $null = Assert-ValueParity @{ targetTier = 'silver'; podLabels = @{ $invalidKey = 'valid' } } -HelperReject -HelmReject -FailurePattern $propertyNamePattern
    }
    # Missing discriminators defer conditions, and required is never checked by
    # the override helper (including required on array items and then branches).
    $null = Assert-ValueParity @{ targetTier = 'silver'; route = @{ host = 'not/a/host' } }
    $null = Assert-ValueParity @{ targetTier = 'silver'; route = @{ enabled = $true } } -HelmReject -FailurePattern 'host'
    $null = Assert-ValueParity @{ targetTier = 'silver'; resources = @{ requests = @{ cpu = '200m' } } }
    $null = Assert-ValueParity @{ targetTier = 'silver'; imagePullSecrets = @(@{}) } -HelmReject -FailurePattern 'name'
    foreach ($name in @('123', 'true', 'synthetic-pull-reference', 'synthetic.secret')) {
        $secretValues = @{
            targetTier = 'silver'
            existingSecret = $name
            imagePullSecrets = @(@{ name = $name })
        }
        $secretRender = Assert-ValueParity $secretValues
        $expectedSecrets = $secretValues | ConvertTo-Json -Depth 4 | ConvertFrom-Json
        Assert-EnvironmentRender $secretRender $expectedSecrets
        if ($name -in @('123', 'true')) {
            Assert-Match $secretRender ('- name: "' + $name + '"') 'Helm must quote numeric/boolean-like pull-secret names.'
        }
        if ($name -eq 'true') {
            Assert-EnvironmentRender ($secretRender.Replace('- name: "true"', "- name: 'true'")) $expectedSecrets
        }
    }
    $expectedPull = [pscustomobject]@{ imagePullSecrets = @([pscustomobject]@{ name = 'synthetic-pull-reference' }) }
    foreach ($wrongRender in @(
        "      imagePullSecrets:`n        - name: synthetic-pull-reference-extra`n",
        "      imagePullSecrets:`n        - name: other`n      containers:`n        - name: synthetic-pull-reference`n"
    )) {
        Assert-Rejected { Assert-EnvironmentRender $wrongRender $expectedPull } 'Environment image-pull secret reference not consumed.'
    }
    foreach ($invalidSecret in @('foo..bar', 'foo.-bar', 'foo-.bar')) {
        $null = Assert-ValueParity @{ targetTier = 'silver'; existingSecret = $invalidSecret } -HelperReject -HelmReject -FailurePattern 'existingSecret'
        $null = Assert-ValueParity @{ targetTier = 'silver'; imagePullSecrets = @(@{ name = $invalidSecret }) } -HelperReject -HelmReject -FailurePattern 'name'
    }
    $bareThen = New-ConfirmedChart -Name 'bare-then' -Tier 'silver'
    $bareSchemaPath = Join-Path $bareThen 'values.schema.json'
    $bareSchema = [IO.File]::ReadAllText($bareSchemaPath) | ConvertFrom-Json
    $bareSchema.properties.podLabels | Add-Member -NotePropertyName then -NotePropertyValue @{ required = @('notAnOverrideRequirement') }
    [IO.File]::WriteAllText($bareSchemaPath, ($bareSchema | ConvertTo-Json -Depth 30))
    Assert-ChartFileSet $bareThen $allowed
    $null = Assert-ValueParity @{ podLabels = @{} } -ChartPath $bareThen
    $bareSchema.definitions | Add-Member -NotePropertyName unusedFixture -NotePropertyValue @{ unsupportedKeyword = $true }
    [IO.File]::WriteAllText($bareSchemaPath, ($bareSchema | ConvertTo-Json -Depth 30))
    Assert-Rejected { Assert-Environment (Join-Path $temporary 'partial-parity.json') $bareSchemaPath } 'unsupported chart schema keyword: unsupportedKeyword'
    $presenceCondition = New-ConfirmedChart -Name 'presence-condition' -Tier 'silver'
    $presenceSchemaPath = Join-Path $presenceCondition 'values.schema.json'
    $presenceSchema = [IO.File]::ReadAllText($presenceSchemaPath) | ConvertFrom-Json
    $presenceSchema.if = @{ required = @('absentDiscriminator') }
    $presenceSchema.then = @{ properties = @{ replicaCount = @{ const = 2 } } }
    [IO.File]::WriteAllText($presenceSchemaPath, ($presenceSchema | ConvertTo-Json -Depth 30))
    Assert-ChartFileSet $presenceCondition $allowed
    $null = Assert-ValueParity @{ replicaCount = 1 } -ChartPath $presenceCondition

    $route = Invoke-LocalHelm -Arguments ($renderArgs + @('--set', 'route.enabled=true', '--set-string', 'route.host=app.example.invalid'))
    Assert-Match $route 'kind: Route' 'Explicit Route not rendered.'
    Assert-Match $route 'host: "app\.example\.invalid"' 'Route ignored confirmed hostname.'
    Assert-Match $route 'insecureEdgeTerminationPolicy: Redirect' 'Route must redirect plaintext.'
    $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set', 'route.enabled=true')) -ExpectFailure -FailurePattern 'host'
    $null = Invoke-LocalHelm -Arguments @('template', 'synthetic', $chart) -ExpectFailure -FailurePattern 'image'
    foreach ($badDigest in @('', 'latest', ('sha256:' + ('A' * 64)), 'sha256:abc')) {
        $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set-string', "image.digest=$badDigest")) -ExpectFailure -FailurePattern 'digest'
    }
    $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set-string', 'image.repository=registry.example.invalid/web:latest')) -ExpectFailure -FailurePattern 'repository'
    $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set-string', 'image.tag=latest')) -ExpectFailure -FailurePattern 'tag'
    $null = Invoke-LocalHelm -Arguments ($renderArgs + @('--set', 'image=null')) -ExpectFailure -FailurePattern 'image'

    $adoptionFixture = Join-Path $temporary 'adopted'
    [void][IO.Directory]::CreateDirectory($adoptionFixture)
    Assert-Rejected { Get-AdoptedFile $adoptionFixture } 'No adopted'
    $adoptionFile = Join-Path $adoptionFixture 'development.json'
    [IO.File]::WriteAllText($adoptionFile, '{"image":{"repository":"REPLACE_WITH_REVIEWED_IMAGE_REPOSITORY","digest":"REPLACE_WITH_REVIEWED_SHA256_DIGEST"}}')
    Assert-Rejected { Get-AdoptedFile $adoptionFixture } 'placeholder'
    [IO.File]::WriteAllText($adoptionFile, $json)
    Assert-True (@(Get-AdoptedFile $adoptionFixture).Count -eq 1) 'Valid synthetic adopted file rejected.'
    [IO.File]::WriteAllText((Join-Path $adoptionFixture 'arbitrary.json'), $json)
    Assert-Rejected { Get-AdoptedFile $adoptionFixture } 'Unexpected adopted'

    if ($inCrow) {
        $exampleDirectory = Join-Path $temporary 'reviewed-synthetic-environments'
        [void][IO.Directory]::CreateDirectory($exampleDirectory)
        foreach ($name in @('development', 'test', 'production')) {
            $raw = [IO.File]::ReadAllText((Join-Path $pack "environments/$name.json"))
            Assert-Match $raw 'REPLACE_WITH_REVIEWED_IMAGE_REPOSITORY' 'Distributed environments must be unmistakable placeholders.'
            $null = Invoke-LocalHelm -Arguments @('template', 'synthetic', $chart, '-f', (Join-Path $pack "environments/$name.json")) -ExpectFailure -FailurePattern 'image'
            Assert-True ($raw -notmatch '"(targetTier|DataClass)"\s*:') 'Distributed environments must not pick a real tier/classification.'
            # Only disposable synthetic copies declare a tier. Preserve every
            # environment profile's distinct non-image settings in that copy.
            $values = $raw | ConvertFrom-Json
            $values.image = @{ repository = $repository; digest = $digestA }
            $values | Add-Member -NotePropertyName targetTier -NotePropertyValue 'silver'
            [IO.File]::WriteAllText((Join-Path $exampleDirectory "$name.json"), ($values | ConvertTo-Json -Depth 12))
        }
        $examples = @(Get-AdoptedFile $exampleDirectory)
        Assert-True ($examples.Count -eq 3) 'All synthetic environment profiles must be adopted for regression checks.'
        foreach ($example in $examples) {
            $null = Invoke-LocalHelm -Arguments @('lint', $chart, '--strict', '-f', $example.FullName)
            $result = Invoke-LocalHelm -Arguments @('template', 'synthetic', $chart, '-f', $example.FullName)
            Assert-EnvironmentRender $result ([IO.File]::ReadAllText($example.FullName) | ConvertFrom-Json)
        }
        $app = [IO.File]::ReadAllText((Join-Path $pack 'gitops/application.yaml.template'))
        $appPathPattern = '(?m-i)^    path: delivery/chart\r?$'
        Assert-Match $app $appPathPattern 'Application must sync only chart.'
        $lfApplication = $app.Replace("`r`n", "`n")
        foreach ($application in @($lfApplication, $lfApplication.Replace("`n", "`r`n"))) {
            Assert-Match $application $appPathPattern 'Application chart isolation must accept LF and CRLF.'
            foreach ($unsafePath in @('delivery', 'delivery/migrations', 'delivery/chart/../migrations', 'delivery/chart-extra', 'delivery/Chart')) {
                $unsafeApplication = $application.Replace('path: delivery/chart', "path: $unsafePath")
                Assert-True ($unsafeApplication -notmatch $appPathPattern) "Application path isolation accepted: $unsafePath"
            }
        }
        Assert-Match $app '\.\./environments/REPLACE_WITH_ONE_ADOPTED_ENVIRONMENT\.json' 'Application must select exactly one reviewed environment.'
        Assert-True ($app -notmatch '(?m)^\s*(syncPolicy|finalizers|hooks|sync-wave|CreateNamespace|automated|prune|selfHeal):') 'Application must be inert.'
        $job = [IO.File]::ReadAllText((Join-Path $pack 'migrations/job.yaml.template'))
        foreach ($pattern in @('kind: Job', 'backoffLimit: 0', 'restartPolicy: Never',
            'activeDeadlineSeconds: "REPLACE_WITH_REVIEWED_POSITIVE_SECONDS"',
            'REPLACE_WITH_UNIQUE_RELEASE_ARTIFACT_ATTEMPT_NAME',
            'REPLACE_WITH_SEPARATE_PREEXISTING_MIGRATION_SERVICEACCOUNT', '@sha256:',
            'automountServiceAccountToken: false', 'secretRef:')) {
            Assert-Match $job $pattern "Migration control missing: $pattern"
        }
        Assert-Match $job 'template:\r?\n    metadata:\r?\n      labels:\r?\n        "DataClass": "REPLACE_WITH_OWNER_CONFIRMED_MIGRATION_DATACLASS"\r?\n    spec:' 'Migration classification must be a separate POD-template placeholder.'
        Assert-Match $job 'Every Emerald pod' 'Migration starter must explicitly require Emerald pod classification.'
        Assert-Match $job 'Other tiers may omit this label only after their operator policy confirmation' 'Migration omission must retain the per-tier operator gate.'
        Assert-True ($job -notmatch 'ttlSecondsAfterFinished|helm\.sh/hook|argocd\.argoproj\.io/|runAsUser|runAsGroup|fsGroup') 'Migration cleanup/hook/identity boundary violated.'
        $verify = [IO.File]::ReadAllText((Join-Path $pack 'workflows/verify-cd.yml.template'))
        Assert-True ($verify -notmatch 'secrets\.|: write|id-token|pull_request_target|self-hosted') 'PR verification must be isolated/read-only/secret-free.'
        Assert-Match $verify 'contents: read' 'PR verification requires read-only permission.'
        Assert-Match $verify '\-EnvironmentDirectory ./delivery/environments' 'Verification must render actual adopted environments.'
        Assert-Match $verify 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1' 'Unreviewed checkout pin.'
        Assert-Match $verify 'persist-credentials: false' 'Checkout must not persist credentials.'
        $promote = [IO.File]::ReadAllText((Join-Path $pack 'workflows/promote-cd.yml.template'))
        Assert-True ($promote -notmatch 'pull-requests:|id-token:|self-hosted|kubectl|helm upgrade|helm install|git push|--force') 'Promotion must remain branch-only and least-privilege.'
        Assert-Match $promote 'workflow_dispatch:' 'Promotion must be manual.'
        Assert-Match $promote 'contents: write' 'Promotion branch publication permission missing.'
        Assert-Match $promote 'actions: read' 'Promotion artifact-read permission missing.'
        Assert-Match $promote 'REPLACE_WITH_PROTECTED_PROMOTION_ENVIRONMENT' 'Promotion must use reviewed environment protection.'
    }

    if ($PSBoundParameters.ContainsKey('EnvironmentDirectory')) {
        Assert-True (-not [string]::IsNullOrWhiteSpace($EnvironmentDirectory)) 'EnvironmentDirectory cannot be empty.'
        $directory = (Get-Item -LiteralPath $EnvironmentDirectory -Force).FullName
        $adopted = @(Get-AdoptedFile $directory)
        foreach ($file in $adopted) {
            $null = Invoke-LocalHelm -Arguments @('lint', $adoptedChart, '--strict', '-f', $file.FullName)
            $actual = Invoke-LocalHelm -Arguments @('template', 'synthetic', $adoptedChart, '--namespace', 'synthetic', '-f', $file.FullName)
            $identity = ([IO.File]::ReadAllText($file.FullName) | ConvertFrom-Json).image
            Assert-True ($actual.Contains("$($identity.repository)@$($identity.digest)")) 'Adopted digest not consumed.'
            Assert-EnvironmentRender $actual ([IO.File]::ReadAllText($file.FullName) | ConvertFrom-Json)
        }
        Write-Output "Rendered $($adopted.Count) adopted environment(s) offline."
    } elseif (-not $inCrow) {
        throw 'Consumer verification requires -EnvironmentDirectory with at least one adopted reviewed file.'
    }
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Recurse -Force }
}
Write-Output 'OpenShift original-resource lint/schema/render assertions passed. No Kubernetes/Argo API validation or deployment performed.'
exit 0
