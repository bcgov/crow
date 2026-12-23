---
name: crow-raven-setup
description: Guide selective setup and maintenance of Raven MCP servers and codebase-memory-mcp, including conditional SonarScanner CLI and .NET/MSBuild setup, freshness checks, explicit updates, and rollback.
---

# Crow Raven Setup

Use this skill when installing, configuring, checking, updating, or rolling
back Crow's Raven MCP server and codebase-memory-mcp dependencies.

## Context-efficient loading

1. Load [`modules/foundation.md`](modules/foundation.md) for every use.
   Load [`modules/onboarding.md`](modules/onboarding.md) for local credential
   entry, recovery, readiness checks, and client activation.
2. Load [`resources/raven-servers.json`](resources/raven-servers.json) only
   when presenting or validating Raven server choices.
3. Load [`modules/delivery-and-updates.md`](modules/delivery-and-updates.md)
   when selecting a Raven distribution, checking freshness, or rolling back.
4. Load [`modules/sonar-scanners.md`](modules/sonar-scanners.md) only when
   Sonar MCP is active/configured or the `sonar` server is selected for the
   current setup, and scanner setup or maintenance is in scope.
5. Load [`modules/sysdig-skills.md`](modules/sysdig-skills.md) only when the
   `sysdig-secure-mcp` server is selected for the current setup or the user
   asks to install or update Sysdig's skills.

## Workflow

Before step 1, resolve requested server IDs/groups using only the bundled
catalog. Remote-only selections go directly to step 7, then step 8; skip
steps 1 through 6 and 9, including setup state, promotion reconciliation,
fragment repair, update-hook and scanner inspection. Do not run `status` or
`check` for this path. Select Sysdig's tenant region from the catalog, asking
if it was not supplied; use `--region <code>` on preview and apply. Never
default to US East. Only local or mixed selections enter the local-state
workflow; clarify unresolved selection before inspecting state.

1. Inspect existing state with `node scripts/crow-raven-setup.mjs status`
   and inspect the optional
   user-level Copilot update-hook decision with
   `node scripts/crow-raven-setup.mjs update-hook status` when the active
   client is Copilot Local, Copilot Agent Host, or Copilot CLI. When its
   decision is `pending`, offer the hook once and install it only after
   explicit user consent; persist a decline with `update-hook decline`. Do not
   repeat a recorded offer. If the decision is `missing`, ask whether to
   restore the previously enabled hook. If the decision is `recoverable`, the
   matching hook file exists but its persisted opt-in is missing; ask the user
   to confirm recovery, then run `update-hook install --confirm` before
   reporting it enabled. If `conflicting`, preserve the different file; after
   separate approval, use `update-hook replace --hook-sha256 <status digest>
   --confirm` and report the backup. The hook checks Crow, plus bundled
   Raven and codebase-memory-mcp when they are recorded in Crow Setup state;
   source-pinned Raven revisions remain covered by the setup freshness check.
   When setup state uses a non-default directory, pass
   `--setup-state-dir <path>` consistently to hook status, install, and removal
   commands. Skip this offer for non-Copilot or unknown clients.
   Detect an installed Sonar MCP from the active `sonar_run_scan` tool or the
   selected client's configured `sonar` (Crow/Raven catalog ID) or
   `sonar-mcp` server. A project's `crow.config.sonar` section alone is not
   evidence that the server is installed. If present, load
   `modules/sonar-scanners.md` and inspect scanner versions, client launch
   environment, and .NET SDK version once. Do not install the SDK implicitly.
   Preserve a concise handoff record of client/path, catalog IDs,
   prerequisite and Sonar inventory, auth status, setup/hook state, approvals,
   plan digest, and remaining gates; retry only failed checks.
2. Validate exact requested IDs against the bundled catalog without asking
   for redundant selection confirmation. IDs under `remoteServers` (for example
   `sysdig-secure-mcp`) follow the pre-step-1 branch and skip credential scripts
   (OAuth sign-in happens in the client). Mixed local/remote requests use
   `--remote <id,...> --include-managed` on both preview and apply, plus
   `--region <code>` for Sysdig. Without `--include-managed`, no local managed
   entries are read or merged. Confirm only lists derived from
   broader groups. If the user selects `sonar`, load
   `modules/sonar-scanners.md` for the new installation even if the server is
   not yet configured in the client. Record an explicit `--no-raven` choice
   when the user wants only codebase-memory-mcp. Run `preflight --delivery
   release|source|none` (and `--sonar` when selected) once after selection;
   record paths/versions and GitHub CLI authentication. Stop before planning
   a release if `gh auth status` fails. Recheck only the changed prerequisite
   on retry; obtain separate approval before installing any prerequisite.
3. Use Raven's attested bundled release by default. Use `--delivery source`
   only as an explicit fallback. Generate the exact setup plan, present its
   SHA-256 digest and effects, and obtain confirmation bound to that unchanged
   plan. The reviewed local catalog targets Raven 0.4.0; use
   `modules/delivery-and-updates.md` for the upgrade requirements.
4. Use `crow-raven-setup.mjs`; do not recreate its installation, version
   resolution, state, or fragment-generation logic in model-authored commands.
   This script manages Raven and codebase-memory-mcp only. The setup agent
   executes Sonar scanner commands with `execute` using
   `modules/sonar-scanners.md`; keep its preview, confirmation, state, and
   rollback separate from the script's plan.
   Its `check` command also reports an outstanding global APM update for Crow
   when Crow is APM-managed; it never applies that update. If `apm outdated`
   reports a newer Crow release but `apm update --global` leaves an exact-pinned
   install unchanged, explain that the exact tag is fixed. After confirmation,
   recommend the canonical complete package `bcgov/crow#stable`. The legacy
   collection selectors remain recognized compatibility addresses; see
   [delivery and updates](modules/delivery-and-updates.md) for mutable-ref
   two-pass legacy migration and immutable-pin behavior. Preview effects and require explicit
   confirmation before installs, selector changes, or removals. Never
   automatically change a user's profile.
5. Follow [onboarding](modules/onboarding.md): installation completes before
   authentication. After separate approval, `credentials --confirm` opens
   Raven's scoped helper in a user-controlled terminal. `verify --confirm`
   checks each server; use field-level repair and `verify --retry --confirm`
   without reinstalling. Older helpers fail the capability gate explicitly.
   Never request secrets in chat or download a script manually.
   On Linux, skip credential-store entry and use the approved environment
   workflow before verification. Legacy files require separately approved
   native import on Windows/macOS; never read or delete them through Crow.
6. When Sonar MCP is installed or `sonar` is selected in the current setup,
   use `modules/sonar-scanners.md` to set up or update the generic SonarScanner
   CLI and, when a compatible .NET SDK is available, the .NET/MSBuild scanner.
   Execute only the confirmed plan and surface command errors.
7. Use `config preview` and separately approved `config apply
   --approval-sha256 <digest> --confirm` to merge into the active supported
   client. VS Code Copilot sessions and Copilot CLI use the same global
   `$COPILOT_HOME/mcp-config.json` (`~/.copilot/mcp-config.json` by default)
   with `mcpServers`; choose `--client copilot`. If VS Code has pending
   migration of old profile entries, let the editor finish migrating first,
   then preview global configuration and verify migrated or already installed
   entries rather than duplicating them. Never write profile `mcp.json` or
   `settings.json`. A different
   editor may use `--client portable --config <verified-path>` only when its
   documented schema is `mcpServers`; otherwise use its own native flow
   without inventing a write target. Stop on collisions, malformed files,
   or stale preview. A changed selected-name entry may be replaced only
   when it matches the verified previous Crow-managed fragment; preview
   replaced IDs and obtain approval for them too. Report backup and verify
   the result.
8. When `sysdig-secure-mcp` is selected in the current setup, offer to install
   Sysdig's skills directly from `github.com/sysdig/skills` using
   `modules/sysdig-skills.md`: read-only discovery, a separately approved exact
   CLI version and tag-resolved commit, the full default set of six skills
   (finding through remediation), and no API-token skills unless the user asks. Declining
   does not block the MCP configuration.
9. Verify selected servers through their actual client tools after reconnect
   or the required restart, then record only actually observed checks with
   `client-proof` as defined in the onboarding module. Report installed, configured, protocol,
   authenticated, and client-visible status separately, keeping pending
   read-only probes explicit. When Sonar MCP is installed or selected and a
   compatible SDK is available, verify the scanner module's no-analysis
   integration gate using the installed Raven resolver and exact derived
   MSBuild file, not global-tool inventory. Otherwise follow its CLI-only
   branch: gate promotion/rollback on CLI version checks, skip MSBuild changes
   and the combined verifier, and report MSBuild blocked.
   Recheck each CLI promotion/rollback and report tool installation, Raven
   integration, MCP environment visibility, and full analysis separately.
   On every subsequent setup or maintenance invocation, check for newer
   compatible stable scanner releases
   and offer updates for confirmation. Report delivery assurance, versions,
   the previous rollback target, and any failed checks.

Run `node scripts/crow-raven-setup.mjs help` for the command contract.

## Completion gate

- Selection is explicit and catalog-valid.
- For local or mixed setup, Raven release provenance is verified (or source
  fallback is immutable), and package versions are exact.
- State and generated configuration contain no credentials.
- Existing client configuration is preserved.
- Remote-only setup does not inspect or change local setup, promotion,
  fragment, hook, or scanner state; Sysdig uses the selected allowlisted region.
- Sysdig skills are installed only after a separate confirmation; declining
  leaves the MCP configuration intact, and no API token is requested or stored.
- Setup or maintenance verification succeeds without hidden fallback.
- Authentication failures retain installed artifacts; pending client checks
  or a required restart never count as a working client implementation.
- For local or mixed requests with Sonar and a compatible SDK, the scanner
  module's actual-resolver, derived-file and no-argument startup checks pass,
  without test bypass, after installation and each CLI promotion/rollback.
  Without that SDK, CLI-only version checks gate installation, promotion and
  rollback; no MSBuild changes or combined verifier run, and MSBuild is blocked.
  Tool installation, Raven integration and MCP visibility remain distinct.
  Setup does not run or prove a full analysis.
