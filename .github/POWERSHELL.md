# PowerShell analysis and justified exceptions

Run from the repository root with PSScriptAnalyzer 1.25.0:

```powershell
Install-Module PSScriptAnalyzer -RequiredVersion 1.25.0 -Scope CurrentUser
& .\.github\scripts\Test-CrowPowerShell.ps1
& .\.github\scripts\Invoke-CrowTests.ps1
```

Use PowerShell 7 for the complete regression runner, matching platform CI.
The lint gate also supports Windows PowerShell 5.1; compatibility CI runs
selected application validators on that runtime.

The [lint gate](scripts/Test-CrowPowerShell.ps1) analyzes all PowerShell files
under `.apm` and `.github` recursively with the default rules at Error and
Warning severity. **Any unsuppressed error or warning fails CI**, including
asset scripts, not just CI tooling. No rules or directories are excluded.
Information-level suggestions are outside this gate.
The [gate regression suite](tests/Test-CrowPowerShell.Tests.ps1) checks both
script roots and verifies that a local exception does not hide another warning.

## Remediation

The initial 1.25.0 run reported 171 diagnostics. Of these, 150 were corrected:

| Rule | Count | Correction |
| --- | ---: | --- |
| PSAvoidUsingWriteHost | 97 | Use `Write-Information -InformationAction Continue`: progress remains visible without contaminating success-stream return values. Remove the one console-color argument. |
| PSReviewUnusedParameter | 20 | Remove unused no-op callback parameters; explicitly capture parameters used by nested functions or regex evaluators. Preserve public parameters. |
| PSUseSingularNouns | 20 | Rename private helper functions and their call sites to singular or unambiguous nouns. Script entry points and output contracts are unchanged. |
| PSAvoidGlobalVars | 5 | Share one in-memory release-state object with the CLI mock instead of custom global variables. |
| PSAvoidAssignmentToAutomaticVariable | 4 | Rename local `$matches` collections and test `$input` objects so they cannot overwrite PowerShell's automatic variables. |
| PSUseApprovedVerbs | 2 | Use `Complete-Paragraph` and `Invoke-TestReportRender` for private helpers. |
| PSUseDeclaredVarsMoreThanAssignments | 1 | Discard the unused Git root output explicitly while retaining the exit-code check. |
| PSUseBOMForUnicodeEncodedFile | 1 | Construct the Unicode test payload from code points: source remains ASCII and tests retain the same UTF-8 bytes on PowerShell 5.1 and 7. |

## Exceptions (21 added diagnostics)

All exceptions use `SuppressMessageAttribute` on the **individual function's
parameter block**, with a `Justification`. They do not suppress the rest of
the file or another rule. These are deliberate behavior-preserving exceptions,
not unresolved defects.

### PSUseShouldProcessForStateChangingFunctions: pure operations (8)

These functions only return in-memory data or transformed strings. They do
not mutate files, services, or other external state; adding confirmation would
misrepresent their behavior and could remove required return values.

- [CrowBusinessRules.psm1](../.apm/skills/crow-business-rules/scripts/CrowBusinessRules.psm1):
  `New-CrowMarkupToken`, `Set-CrowSvgAccessibleName`.
- [Test-ArchitectureOutput.Tests.ps1](../.apm/skills/crow-architecture-review/scripts/Test-ArchitectureOutput.Tests.ps1):
  `New-ValidArchitectureDocument`, `New-ValidSecurityHandoff`.
- [Test-CrowBusinessRules.Tests.ps1](../.apm/skills/crow-business-rules/scripts/Test-CrowBusinessRules.Tests.ps1):
  `New-BaseData`, `New-ProbeHtml`.
- [Test-DataChangeHandoff.ps1](../.apm/skills/crow-legacy-modernization/scripts/Test-DataChangeHandoff.ps1):
  `New-IdTable`.
- [Test-DataChangeHandoff.Tests.ps1](../.apm/skills/crow-legacy-modernization/scripts/Test-DataChangeHandoff.Tests.ps1):
  `New-Handoff`.

### PSUseShouldProcessForStateChangingFunctions: test fixtures (10)

These private test helpers deliberately create or remove synthetic fixtures
under suite-owned temporary directories. Independently skipping setup or
cleanup would invalidate assertions or leak fixtures. They are not production
commands and are not exposed as user-facing operations.

- [Test-CrowCollectionCompatibility.Tests.ps1](../.apm/skills/crow-agent-skill-authoring/scripts/Test-CrowCollectionCompatibility.Tests.ps1):
  `Reset-ContractFixture`.
- [Test-ArchitectureOutput.Tests.ps1](../.apm/skills/crow-architecture-review/scripts/Test-ArchitectureOutput.Tests.ps1):
  `New-MonorepoFixture`.
- [Test-CrowBusinessRules.Tests.ps1](../.apm/skills/crow-business-rules/scripts/Test-CrowBusinessRules.Tests.ps1):
  `New-CaseDirectory`, `New-PathDiscoveryStub`, `New-StubGit`.
- [Test-DataChangeHandoff.Tests.ps1](../.apm/skills/crow-legacy-modernization/scripts/Test-DataChangeHandoff.Tests.ps1):
  `New-FixtureLink`, `Remove-FixtureLink`.
- [Test-CrowReleaseGuards.ps1](../.apm/skills/crow-release/scripts/Test-CrowReleaseGuards.ps1):
  `New-TestRepository`.
- [Test-SolutionArchitectureOutput.Tests.ps1](../.apm/skills/crow-solution-architecture/scripts/Test-SolutionArchitectureOutput.Tests.ps1):
  `New-TestOutputLink`, `Remove-TestOutputLink`.

### PSUseShouldProcessForStateChangingFunctions: transactional writers (2)

[Sync-CrowTestingTemplate.ps1](../.apm/skills/crow-testing/scripts/Sync-CrowTestingTemplate.ps1):
`Set-BytesAtomic`, `Set-TextAtomic` are private implementation helpers.
The script's required `Action` selects the requested operation; its callers
already validate paths, fingerprints, and drift before writing. File writes,
registry updates, and rollback must run together. Independently declining a
helper write could leave an installed file inconsistent with its registry,
or prevent restoration after failure.

These helpers intentionally have no independent `WhatIf` or confirmation
contract. This exception does **not** add dry-run support to the script;
use its read-only `Audit` action for inspection. Adding transaction-wide
`ShouldProcess` would be a separate behavior change requiring its own design
and regression tests.

### PSUseLiteralInitializerForHashtable: case-sensitive identifiers (1)

[Test-DataChangeHandoff.ps1](../.apm/skills/crow-legacy-modernization/scripts/Test-DataChangeHandoff.ps1):
`New-IdTable` requires `StringComparer.Ordinal` because handoff identifiers
are case-sensitive. A literal `@{}` is case-insensitive and would incorrectly
merge distinct identifiers or accept references with the wrong case.

### Previously justified exceptions retained (3)

These were already suppressed before the 171-diagnostic baseline. They remain
function-local, bringing the complete suppressed Error/Warning count to 24:

- `Get-IdTable` in [Test-HighAvailabilityOutput.ps1](../.apm/skills/crow-high-availability/scripts/Test-HighAvailabilityOutput.ps1)
  suppresses `PSUseLiteralInitializerForHashtable` to enforce the same ordinal,
  case-sensitive identifier contract described above.
- `Reset-Fixture` in [Test-CrowReleaseWorkflow.Tests.ps1](tests/Test-CrowReleaseWorkflow.Tests.ps1)
  suppresses `PSUseShouldProcessForStateChangingFunctions` because it resets
  isolated synthetic workflow-test state, including the event fixture.
- `Invoke-RestMethod` in [Test-CrowReleaseWorkflow.Tests.ps1](tests/Test-CrowReleaseWorkflow.Tests.ps1)
  suppresses `PSAvoidOverwritingBuiltInCmdlets` because its script-local HTTP
  fake prevents live provider calls while exercising workflow approval and
  authorization checks. The test runner isolates each suite in a child process.

## Maintaining exceptions

Fix genuine defects rather than suppressing them. For any new exception,
document the exact function and rule here and explain the invariant that a
suggested fix would break. Keep the suppression function-local, retain default
rules, and run the lint gate before the affected regression suites.
