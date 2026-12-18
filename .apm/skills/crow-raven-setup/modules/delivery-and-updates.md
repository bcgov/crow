# Raven Delivery and Update Policy

## Current delivery choices

### 1. Attested bundled runtime release (default)

Raven publishes a SemVer release of the tested suite with platform archives,
native launchers, a bundled Node runtime, production dependencies, a versioned
server catalog, SPDX SBOMs, source commit metadata, clean-runner smoke results,
and GitHub build attestations. Crow verifies the archive digest, GitHub
attestation, and embedded metadata before promoting the staged runtime.

SHA-256 files provide corruption detection but are not publisher
authentication. Crow should trust a release only after verifying its signed
manifest or provenance against a documented publisher identity.

A suite version is the simplest near-term compatibility contract. The catalog
should still carry per-server versions so Raven can split lifecycles later
without changing Crow's selection model.

### 2. Pinned source revision (explicit fallback)

When a Raven release does not support the current platform, or the user
explicitly requests source delivery, Crow may clone an immutable commit into a
versioned user-local directory, run `npm ci`, build it, and generate launch
entries for selected servers. This requires a local toolchain and executes
dependency lifecycle scripts, so disclose its lower assurance and obtain
confirmation. Never fall back silently.

Pin the commit, lockfile, and supported Node version. Build a new directory
before switching state; never update the active checkout in place.

## Raven release contract

- Raven's public runtime and catalog contract began at `0.1.0` and remains
  pre-stable; do not infer stability from repository age.
- Tag releases as `v<version>` and publish immutable assets from that tag.
- Version the suite, every server, and the catalog schema explicitly.
- Produce a signed manifest containing artifact digest, source commit, server
  ID, launcher, protocol compatibility, runtime requirements, permissions,
  deprecation state, and security status.
- Publish provenance and an SBOM from protected CI, and make release assets
  immutable.
- Define support, security-fix, deprecation, and rollback windows before a
  stable `1.0.0`.

## Freshness and updates

### Upgrading to Raven 0.4.0

The reviewed local catalog targets the 17 bundled Raven 0.4.0 servers.
Keep exact package-version, entrypoint, and access checks; never bypass a
catalog mismatch or silently fall back to source delivery. The existing
state remains the rollback target until the replacement passes verification.
Sysdig remains a separately configured hosted endpoint, not a bundled server.

Before approval, disclose the
[Raven 0.4.0 upgrade notes](https://github.com/bcgov/raven/releases/tag/v0.4.0):

- Settings come from the encrypted Windows/macOS store or actual environment
  variables. A legacy `~/.raven/.env` is never read automatically on any
  platform. Follow [onboarding](onboarding.md) for separately approved native
  import; do not read or delete the file through Crow. Linux uses approved
  environment injection, not a Raven credential store.
- Credential entry uses the shared scoped helper, including field-level
  repair. Invalid environment overrides must be corrected at their source,
  not repeatedly entered in the encrypted store.
- macOS stores larger than one keychain item cannot be read by Raven 0.3.0
  or earlier. Preserve the store and retain a compatible runtime; runtime
  rollback never rolls back credentials.
- Empty optional settings use their defaults or next aliases rather than
  disabling those fallbacks. Explicit environment overrides remain active.
- `ADO_BASE_URL` and `SONARQUBE_URL` require HTTPS and reject credentials,
  queries, and fragments. Existing HTTP configurations need user correction
  through Raven's credential workflow; do not read or echo secret values.
- Azure DevOps Services requires `ADO_BASE_URL=https://dev.azure.com`, with
  the organization in `ADO_DEFAULT_COLLECTION`, not in the base URL path.
  Azure DevOps Server URL paths are unchanged.

Resolve the exact requested release with `plan --raven-version 0.4.0` and the
selected server IDs. Keep codebase-memory-mcp version changes explicit in the
same reviewed plan; an update notification is not permission to install it.
Preserve attestation, configuration approval, startup checks, and rollback.

### Windows codebase-memory-mcp installer compatibility

Crow 1.0.1 accepts the numeric candidate-verification timeout used by the
codebase-memory-mcp 0.13.0 installer instead of requiring the older exact
15-second declaration. It preserves upstream timeouts at or above two minutes,
including 0.13.0's five-minute timeout, and temporarily extends shorter legacy
values to two minutes. Temporary changes are restored even if process launch
throws; the installer retains a ten-minute overall limit. Unrecognized timeout
declarations still stop setup rather than bypassing the compatibility check.

This is installer compatibility, not a dependency version pin. New plans
continue to resolve the registry's latest version unless an exact version is
requested. Inspect and approve the resolved version before installation.
Package integrity, startup verification, staged promotion, and the previous
runtime rollback target remain required. An installer failure activates neither
staged update. Retry with a newly reviewed plan after updating Crow; do not
edit the downloaded installer or bypass integrity checks by hand.

### Windows module lookup compatibility in Crow 1.0.1

PowerShell 7 can pass its `PSModulePath` through bundled Raven's Node process
to Windows PowerShell. That can select an incompatible
`Microsoft.PowerShell.Security` module and prevent DPAPI cmdlet autoload even
when the encrypted store is valid. Do not reset or recreate credentials for
this failure.

Crow removes that variable only from its Windows Raven helper and credential
terminal child environments. Newly generated Windows Raven MCP definitions
also set `env.PSModulePath` to an empty string, so Windows PowerShell rebuilds
its native module path when the client launches Raven. Other environment
settings, the parent shell, machine/user settings, and attested runtime files
are unchanged. macOS/Linux launches and codebase-memory-mcp entries are unchanged.

Existing verified snapshots remain valid, including rollback targets. After
updating Crow, retry fresh `verify --confirm` with the retained installation
before offering credential repair. To refresh older client launch definitions
and codebase-memory-mcp together, separately approve a new plan for the same
selected Raven 0.4.0 servers and the reviewed codebase-memory-mcp version, complete the
verified software upgrade, then review and approve `config preview` /
`config apply` and reconnect the affected client servers. This is a dependency
upgrade, not an authentication retry; never reinstall automatically to repair
authentication. Rollback restores the retained definitions, so an older Windows
definition may again need a separately approved upgrade for client-side module
isolation. Credentials are never rolled back.

### Native codebase-memory-mcp executable integrity in Crow 1.0.2

Crow 1.0.2 records and verifies the SHA-256 digest of the installed
`codebase-memory-mcp` native executable (`bin/codebase-memory-mcp` on POSIX and
`bin/codebase-memory-mcp.exe` on Windows) alongside `package-lock.json`
integrity and the `bin.js` shim across setup, freshness checks, verification,
client activation, and rollback. Missing, non-regular-file, or modified native
executables fail closed before reuse or promotion.

Existing pre-1.0.2 snapshots that lack a recorded native executable digest
remain readable by `status`, `update-check`, `plan`, and `setup`, but fail
closed on `check`, `verify`, `credentials`, `client-proof`, `config`, and
`rollback` to a pre-1.0.2 `previous` snapshot rather than trusting an
unverified binary on disk. Re-establish a verified installation from the pinned
npm package source with a newly reviewed `plan` (using
`--codebase-memory-version <version>` to keep a specific version) and
`setup --confirm`.

Startup verification terminates its owned process tree on `SIGINT` or `SIGTERM`
before restoring the original signal's normal exit behavior. Its temporary
signal handlers are removed after verification succeeds or fails.
On Linux, process-state checks distinguish live descendants from unreaped
zombies, so a stopped tree does not time out merely because a container's PID 1
has not reaped its exited processes.
If procfs restrictions such as `hidepid` prevent verifying group membership,
cleanup remains bounded and verification fails with an explicit liveness error.
Unreadable PIDs are not assumed unrelated; no additional Linux utility is
required. Retry in an environment that permits process-state inspection.

### Invocation checks

Updates are checked at invocation time, not by a resident process:

- the Raven `check` command checks at most once every 24 hours based on its
  user-local state;
- allow an explicit `--force` check;
- use short network timeouts and report offline or rate-limit failures;
- record only the timestamp and resolved public versions;
- do not send telemetry;
- notify about available changes but never apply them automatically.

The Raven `check` command writes its 24-hour timestamp only after the checks
complete successfully. An APM lookup failure therefore remains eligible for a
retry instead of suppressing checks for a day.

An optional, user-level Copilot hook can check for updates while the user works
with agents. The Raven Setup Agent offers it once; the hook is installed only
after explicit consent. It uses Copilot's user hook directory (`~/.copilot/hooks`
or `$COPILOT_HOME/hooks`) and runs on submitted prompts. It checks Crow's latest
stable GitHub release and, when recorded as installed in Crow Setup state,
Raven's latest stable release and codebase-memory-mcp's npm `latest` version.
For Raven, this release check applies to the bundled-release delivery; use the
Raven Setup Agent's freshness check for pinned-source revisions. Without Crow
Setup state, the hook checks Crow only.

Checks run at most once every 24 hours. If one release source fails, updates
found from the other sources are still reported, and the failed source is
retried after about one hour. The hook reads setup state without rewriting the
managed MCP fragment. It stores its decision, timestamps, and resolved public
versions in `~/.crow/update-check`; no scheduled task is required or installed,
and no update is applied automatically. When Crow Setup uses a non-default
state directory, pass `--setup-state-dir <path>` to `update-hook install` and
use that same argument for later hook status or removal commands. On Windows,
Copilot CLI 1.0.45 or later falls back to Windows PowerShell (`powershell.exe`)
when `pwsh` is unavailable; earlier versions may still require PowerShell 7.
Restart Copilot CLI after installing or changing the hook because user-level
hooks load at startup.
To run a manual check from the Crow package root:

```text
node .apm/skills/crow-raven-setup/scripts/crow-raven-setup.mjs update-check --force
```

Append `--setup-state-dir <path>` when Crow Setup state is stored outside its
default `~/.crow/raven-setup` directory.

When `apm outdated --global` reports a newer Crow release, `apm update --global`
still follows the selector in the global APM manifest. An exact tag such as
`#v0.10.2` is a fixed ref, so APM can report a newer release without changing
the pin.

Crow's `stable` branch follows the latest published stable release. It is
initialized from the latest published release after a successful main-branch
asset validation, then advanced only after a stable GitHub release is
published; drafts, prereleases, and unreleased commits do not advance it. To
migrate an exact-pinned global Copilot install and enable future updates, run:

```powershell
apm install 'bcgov/crow#stable' --global --target copilot
```

After migration, `apm update --global --target copilot` resolves the current
published stable branch. The command `apm install bcgov/crow` without a ref
follows the repository's default branch and can include unreleased changes;
exact version tags and downloaded archives remain fixed and require an
explicit version/ref change.

The old `bcgov/crow/collections/starter-package` and
`bcgov/crow/collections/security-remediation` selectors remain recognized
indefinitely as compatibility-only full-root wrappers from v0.19.0. Their
approved mutable-ref migration uses two confirmed native updates while any
legacy selector remains:

```powershell
apm update --global --target copilot
apm update --global --target copilot
```

The first refreshes wrapper metadata; the second resolves the complete root
graph. Verify complete content after pass two; a first-pass refresh is not
migration success. See the
[collection compatibility contract](../../crow-agent-skill-authoring/modules/collection-management.md).
The update hook compares installed full-root metadata, not the wrapper's
version. Missing root metadata leaves the check incomplete and reports how
to finish the update rather than treating an advanced wrapper as current.
Do not assume that advancing a wrapper ref refreshes its dependency graph.
Uninstalling the direct full package removes all installed Crow package
content, including content needed by legacy aliases; alias-backed copies
are not preserved. Unrelated human-owned files must remain untouched.
Package uninstall does not automatically remove Raven runtimes, credentials,
or MCP client configuration.
APM keeps the legacy selector in
the user's manifest; it does not automatically rewrite it. Recommend
`bcgov/crow#stable` for new installs and when offering canonical-root
migration. Preview any install, selector change, or removal and obtain
explicit confirmation; never change client/profile state automatically.
Installing the canonical root does not itself remove alias entries. Only a
separately confirmed replacement of all legacy selectors changes the plan to
the root's single-update workflow. Never count an explicit install as a native
update pass.

`apm self-update` updates the APM
CLI itself, not Crow. Installs managed outside APM, such as a direct Copilot
plugin install, require their corresponding updater.

Before a Raven dependency update, show the old and new immutable versions,
trust level, selected servers, configuration impact, and rollback target.
Build and verify the replacement before switching the fragment and state.
Retain at least the previous verified runtime. Rollback must restore both
runtime selection and generated configuration, then rerun verification.
Runtime rollback does not roll back user credentials. A macOS record stored
in multiple keychain items by a newer Raven build is unreadable by older
single-item loaders. Preserve the record and use a compatible retained
runtime; never clear credentials or substitute plaintext to make rollback
pass. Legacy files are never a fallback, and external credential changes
require fresh verification rather than cached retry.
