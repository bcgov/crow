# SonarScanner Setup and Maintenance

## Trigger and execution boundary

Use this module when the active session exposes `sonar_run_scan`, the
selected client's configured MCP servers include `sonar` (Crow/Raven's
catalog ID) or `sonar-mcp`, or the user selects the `sonar` server during the
current Raven setup. A project's `crow.config.sonar` section alone is not
evidence that the Sonar MCP server is installed.

The `crow-raven-setup.mjs` script manages Raven and codebase-memory-mcp, not
scanners. The agent executes separately approved scanner operations; keep their
plan and state separate. Use the read-only
[`verify-sonar-scanners.mjs`](../scripts/verify-sonar-scanners.mjs) for the
integration check below. Surface failures explicitly. Do not run an analysis
unless separately requested; scanner setup never runs `begin`, `end`, or
`sonar_run_scan`.

## Raven's discovery contract

Inspect the selected installed Raven runtime's
`@nrs/sonar-mcp/dist/sonar-scanner.js` before planning. Raven 0.3.0 and 0.4.0
use `getScannerPath(scannerBin || SONAR_SCANNER_BIN || "sonar-scanner")`, then
derive `../msbuild` relative to the resolved CLI's `bin` directory. They prefer
`SonarScanner.MSBuild.exe`, falling back to `SonarScanner.MSBuild.dll` launched
with `dotnet`. Both require a real file outside test mode.

A global `dotnet-sonarscanner` tool is **not discovered**. Package inventory,
`dotnet sonarscanner` usage, MCP protocol/authentication, or correct PATH alone
cannot satisfy this contract. Do not install or update a global tool as the
Raven integration fix, and preserve an existing global tool used independently.
If another Raven version changes this contract, stop and review the verifier
and layout against that runtime rather than assuming compatibility.

## Inventory and prerequisites

Inspect the CLI, the Raven-derived MSBuild file, and any independent global
tool separately:

- Locate the generic CLI with `Get-Command sonar-scanner` or
  `Get-Command sonar-scanner.bat` on Windows, and `command -v sonar-scanner`
  on macOS or Linux. Run `sonar-scanner --version` (or
  `sonar-scanner.bat --version` on Windows).
- Resolve `dotnet` from PATH or the platform's expected user/system SDK
  directories; invoke the resolved executable directly when it is outside
  this process's PATH. Check the SDK with `dotnet --version` and
  `dotnet --list-sdks`, then compare
  the installed SDKs with the selected scanner release's documented
  requirements. `dotnet tool list --global` inventories legacy independent
  tools only; it is not integration evidence. Do not use
  `dotnet sonarscanner --version`, which is not supported.
- Record the resolved CLI path, its `current` target, the adjacent `msbuild`
  link and target, the exact derived executable/DLL, installed versions, and
  the selected Raven resolver module. Inspect links without following them
  during replacement or cleanup.

Record inventory once in the handoff; after a prerequisite change refresh
only affected facts. Do not reinstall a previously repaired layout when it
already passes the contract, version, provenance, and integration checks.

MCP does not expose another process's `PATH`. Inspect an explicit `env.PATH`
in the selected client's server configuration when present; otherwise compare
against the user-level environment used to launch the client. Do not read or
display credentials while inspecting configuration. If the MCP process's
effective environment cannot be established, report local installation as
verified but MCP visibility as unverified; do not claim the scanner is ready
for that server. If a PATH or client-configuration change is needed, include
its exact effect in the preview and obtain confirmation. Preserve existing
PATH entries, restart the MCP server or client when required, and re-check
visibility after restart.

Check the SDK and the selected .NET archive's runtime requirements against
official guidance. Prefer the portable .NET archive with
`SonarScanner.MSBuild.dll` when compatible; use an official executable archive
only on its supported platform with its required runtime. Raven still builds
.NET projects with `dotnet`. If no compatible SDK is installed, use the
CLI-only branch below, report MSBuild scanning as blocked, and ask
separately whether the user wants official .NET SDK installation guidance.
Approval to install SonarScanner is not approval to install the SDK. Do not
install the SDK implicitly or report an unavailable .NET scanner command as
a failed verification.

## Resolve stable versions

Resolve the latest stable version at invocation time from the official
sources:

- [SonarScanner CLI documentation and downloads](https://docs.sonarsource.com/sonarqube-server/analyzing-source-code/scanners/sonarscanner/)
- [SonarScanner for .NET installation guide](https://docs.sonarsource.com/sonarqube-server/analyzing-source-code/scanners/dotnet/installing/)
- [Official .NET scanner releases and archives](https://github.com/SonarSource/sonar-scanner-msbuild/releases)

Use the vendor's current compatibility guidance for the configured SonarQube
server version when it can be determined without exposing credentials. Also
check the .NET scanner's SDK/runtime requirements. If either version
is unknown, report that compatibility is unverified and do not describe the
scanner as confirmed compatible. Use exact stable versions, never a
prerelease or a version copied from an old prompt. If an official release
source is unavailable, report the failure and defer that scanner's install
or update rather than guessing. An unavailable .NET release source does not
block CLI-only setup.

## Preview and install

Before any install or update, show a separate scanner plan containing:

- the detected and target exact versions for each scanner;
- official release/download links and platform/architecture;
- the user-local installation path and MCP-process PATH/configuration impact;
- the expected SHA-256 digest and its trusted official source for each archive;
- installed .NET SDK version and compatibility status for the MSBuild scanner;
- the versioned CLI root, independent MSBuild archive root, and the CLI's
  `msbuild` link/target, including changes when `current` moves;
- the prior paired versions, paths and links, and exact rollback actions; and
- the user-local state file to be created or updated.

For CLI-only setup, mark MSBuild as blocked and omit its archive and link
changes from the plan; existing MSBuild installations remain untouched.

Require explicit confirmation before downloading, extracting, changing links,
environment, or state. Use exact official HTTPS archives, verify SHA-256
against trusted publisher metadata before extraction (for example,
`Get-FileHash -Algorithm SHA256`), and stop on a mismatch. A locally computed
hash alone is not verification. If a trusted digest is unavailable, report
the blocker; do not silently downgrade to HTTPS-only verification.

### CLI-only branch: no compatible .NET SDK

Install or update the generic CLI independently; do not download/extract an
MSBuild archive, create/retarget any `msbuild` link, or run the combined
integration verifier. Preserve existing MSBuild archives and links. Keep the
same approval, checksum, versioned staging, recovery-snapshot and environment
requirements as the integrated branch.

1. Stage only the CLI in
   `~/.crow/sonar-scanners/sonar-scanner-cli/<exact-cli-version>/`. Never
   overwrite an existing version directory; verify it for reuse or stop.
   Run its absolute binary with `--version` (`sonar-scanner.bat` on Windows);
   require exit zero and SonarScanner output with the approved exact CLI version.
2. Only after that check passes, promote `current` to the staged CLI root.
   Use the installed Raven's actual `getScannerPath` to resolve
   `SONAR_SCANNER_BIN || "sonar-scanner"` in the intended launch environment
   (or the explicit per-scan selector). Require an absolute existing CLI
   file, then run that resolved binary with `--version` and the same checks.
   This is a CLI-only check, not the combined verifier.
3. If the post-promotion check fails, restore the previous CLI target and
   approved environment settings, repeat the CLI version check, and report
   both failures if recovery also fails. For a later approved rollback,
   verify the previous CLI by absolute path before restoring `current`, then
   repeat the effective-selector check. A first-install rollback instead
   restores observed absence and verifies removal of the new managed link.
4. Record the current/previous CLI versions and paths plus observed layout
   history, retaining untouched MSBuild inventory. Do not invent absence or
   mark MSBuild integration passed. Report CLI installation/version separately,
   MSBuild **blocked: no compatible .NET SDK**, MCP visibility as observed or
   unverified, and full analysis **not run**.

Once a compatible SDK is separately installed, obtain a new approved plan
for MSBuild and follow the integrated branch; CLI-only success is not a
substitute for its integration check.

### Integrated branch: compatible .NET SDK

Only this branch requires the MSBuild archive/link and combined verifier:

1. Stage the CLI in
   `~/.crow/sonar-scanners/sonar-scanner-cli/<exact-cli-version>/` and the
   official .NET archive independently in
   `~/.crow/sonar-scanners/sonar-scanner-msbuild/<exact-msbuild-version>/`.
   Preserve the complete archive contents and require the executable/DLL
   directly at the MSBuild root. Never overwrite an existing version directory;
   verify it for reuse or stop on a conflict.
2. Create `<versioned-cli-root>/msbuild` pointing to the versioned MSBuild
   root: a directory junction on Windows or directory symlink on macOS/Linux.
   For example, after resolving and approving these absolute paths:

   ```powershell
   New-Item -ItemType Junction -Path (Join-Path $stagedCliRoot 'msbuild') -Target $stagedMsbuildRoot -ErrorAction Stop
   ```

   Use `ln -s` on macOS/Linux. If links are unavailable, stop and report the
   platform/permission blocker. Never replace an unrelated existing directory
   or traverse a junction during deletion.
3. Run the integration verifier against the staged CLI's absolute binary path.
   Only after it passes, promote the CLI directory link at
   `~/.crow/sonar-scanners/sonar-scanner-cli/current`; keep its `bin` on the
   approved MCP PATH. Re-run the verifier using the effective scanner selector,
   including any `SONAR_SCANNER_BIN` override, not just the staged path.
4. On **every integrated CLI promotion or rollback**, verify/recreate the
   destination version's `msbuild` link before changing `current`, even if the MSBuild
   version did not change. The link lives inside each versioned CLI, not
   independently under `current`. For an MSBuild-only update, preview the
   active CLI link retargeting and preserve its previous target for rollback.
5. If any post-promotion check fails, restore the previous paired CLI/link
   targets, re-run verification, and report both the original and recovery
   results. Keep previous verified directories until separately approved
   cleanup. Persist current state only after verification.

Do not modify project files, add tool manifests, change system-wide settings,
or uninstall/update an independent global tool as a side effect.

## State and rollback

Keep scanner tracking separate from Crow Raven setup state at
`~/.crow/sonar-scanners/state.json`. Use this shape, with `null` for values
that are not yet installed:

```json
{
  "schemaVersion": 1,
  "lastCheckedAt": null,
  "cli": {
    "version": null,
    "path": null,
    "previousVersion": null,
    "previousPath": null
  },
  "dotnetMsbuild": {
    "version": null,
    "path": null,
    "previousVersion": null,
    "previousPath": null
  },
  "cliMsbuildLayout": {
    "path": null,
    "target": null,
    "previousPath": null,
    "previousTarget": null
  }
}
```

Store only versions, local paths and the check timestamp; never URLs,
credentials or provider output. `cli.path` and `previousPath` identify
versioned roots, not `current`; layout paths identify their versioned
`msbuild` links and targets identify the independent MSBuild roots.

Before any mutation, preserve a recovery snapshot of state and observed CLI,
MSBuild and link targets, including confirmed absence and approved
environment changes. After successful verification, record the new pair and
the entire previous pair together. `null` means **observed absence**, never
unknown inventory. An old global-tool-only state lacks MSBuild paths and
link history: preserve it, inventory the actual layout, and preview an
approved additive migration. Never interpret its old `previousVersion: null`
as permission to uninstall a global tool. An independently repaired layout
or separate repair-state file must be reconciled against actual files and
links before adoption; do not overwrite or discard it.

For rollback, show the full current/previous pair and obtain confirmation.
Without a compatible SDK, follow the CLI-only rollback checks above and do
not modify MSBuild archives or links. For integrated rollback, restore the
destination CLI's recorded `msbuild` target before repointing
`current`. Restore any approved scanner environment override too, then run
the same verifier against the effective selector. On first-install rollback,
remove only the new managed links whose prior absence was observed, without
following them; preserve independently installed tools. If the prior layout
was broken or global-tool-only, report it as restored but **not integrated**.
Never claim a passing integration check for that rollback. Persist restored
state only after checking the restored versions/layout or confirmed absence;
report any recovery failure and retain the recovery snapshot.

## Freshness and verification

On every setup or scanner-maintenance invocation where Sonar MCP is
configured, compare both installed versions to the current stable releases
from the official sources above. Do not wait for Raven's 24-hour freshness
timestamp. Report available updates and install them only after confirmation;
if the user declines, report which scanner remains behind. The Raven setup
CLI and optional Copilot update hook do not track SonarScanner versions, so
scanner checks require invoking the Raven Setup Agent.

### Required no-analysis integration check

This combined check applies only to the integrated branch with a compatible
SDK. CLI-only promotion and rollback use the independent CLI version checks
above; a blocked MSBuild prerequisite must not prevent those checks.

Use the resolver module from the **selected installed Raven runtime**, not a
copied resolver or another Raven checkout. For bundled releases it is under
`<runtimePath>/runtime/node_modules/@nrs/sonar-mcp/dist/sonar-scanner.js`;
locate the corresponding built module for a source installation. The verifier
loads its actual `getScannerPath` and uses Raven's installed `cross-spawn`.
Pass the expected CLI version and the .NET release's expected usage-banner
version. The .NET banner can be abbreviated: archive build `12.2.0.13188`
reports `12.2`. Do not infer the full build from that banner; exact archive
identity remains established by its approved release and checksum. Keep the
full archive version in state and the observed usage version in the handoff.

```powershell
node .\scripts\verify-sonar-scanners.mjs $ravenScannerModule $cliVersion $msbuildUsageVersion
```

For the staged check, append the staged CLI binary's absolute path as the
fourth argument. For the active check, omit it to use `SONAR_SCANNER_BIN` or
`sonar-scanner`, matching Raven's selector. Run with the selected client's
known launch environment where possible; an explicit per-scan `scannerBin`
must be checked separately if used.

The verifier requires an absolute resolved CLI file, checks the exact derived
MSBuild executable/DLL (EXE first, as in Raven), launches it **without scanner
arguments** (DLL via `dotnet <derived-dll>`), requires exit zero plus usage
and the expected usage-banner version, then requires the CLI's `--version` to succeed.
It refuses `NODE_ENV=test` and `globalThis.vi`; do not enable Raven's test
bypass, mock files, or use `runScan` to validate a real installation.

Report these independently:

- **Tool installed:** verified archive/layout and observed version/startup.
- **Raven integration verified:** the actual resolver, derived file and both
  startup checks passed in the stated environment. The verifier returns
  `verified-in-this-process`, not client proof. After any link, selector,
  runtime or environment change, repeat this check.
- **MCP visibility:** verify the configured/inherited launch environment and
  reconnect/restart as needed. Shell success alone never proves a running
  MCP process sees the same environment; keep it unverified until established.
- **Full analysis succeeded:** only after a separately requested analysis
  actually succeeds. Setup reports **not run**, even when integration passes.
