# Resumable Raven onboarding

Use only for local or mixed selections after the verified installation.
Remote-only OAuth setup never enters this flow.

## Install, authenticate, activate

1. Keep the approved plan, executable/version inventory, and confirmed server
   IDs. `setup` installs verified artifacts without starting Raven services;
   it does not change client configuration. An authentication retry never
   invokes `plan` or `setup` again. `status` recovers the retained installation
   and per-server progress after an interruption.
   Runtime upgrades with no added servers proceed to fresh verification;
   incremental additions offer credential entry scoped to the added servers.
   Local setup commands share an exclusive `setup.lock` in the state directory,
   held throughout credential entry and verification. A concurrent command
   stops without changing progress or the installation; wait for the active
   command to finish and retry. After an interruption, inspect the lock's
   owner PID and any `pendingCredentialTerminal` completion-marker path.
   Remove only that lock after confirming both Crow and any credential helper
   have ended. A dead Crow PID alone does not prove that the separately opened
   helper has stopped. Locks are never reclaimed just because a prompt takes time.
2. Obtain separate approval for credential-store changes. Run
   `credentials --confirm` with the same `--state-dir`, optionally
   `--servers <installed-id,...>`. It capability-checks the installed Raven
   helper and opens a user-controlled terminal. Interactive entry has no time
   limit: keep the setup operation running until the helper exits after saving
   or cancelling. The terminal wrapper writes a completion marker only after
   its foreground helper ends; a saved outcome or a stopped terminal waiter
   alone cannot release the setup lock. Non-interactive checks and provider
   verification retain their bounded timeouts. If the waiter fails, report it
   and continue waiting for helper completion rather than retrying setup or
   verification concurrently. If Crow is interrupted first, preserve its lock
   and pending-terminal record; finish or cancel the original terminal before
   recovering the stale lock. Only sanitized outcomes escape the terminal.
   Never relay secret input/output through
   agent tools, ask for secrets in chat, or provide download/copy-paste steps.
   The helper owns required fields, provider guidance, shared authentication,
   validation, storage, and platform-specific behavior. The existing Raven
   platform scripts use this same workflow, not separate questionnaires.
   Initial entry offers missing required and clearly labelled optional fields;
   configured groups reopen for repair. Explicit `--fields` repairs save only
   prompted fields; no legacy plaintext values are read or imported implicitly.
   Shared Atlassian and SSH groups are entered
   once. Windows uses DPAPI and macOS uses the login keychain. Linux has no
   Raven credential store: skip `credentials` and supply settings through an
   approved launcher or secret manager to both Crow's verification process
   and the actual MCP client. Do not store them in client JSON or `.env` files,
   claim encrypted Linux storage, or launch unsupported credential entry.
   Enter keeps a stored value or skips an unset optional field. `:clear`
   saves an empty value that inspection reports as cleared; it is not exported
   into the server process environment. Optional defaults, aliases and explicit
   client/shell environment overrides remain active. Clearing a required
   field leaves the server unready, not successfully configured; Enter keeps
   that cleared state on later edits. A newly supplied dependent credential
   reopens its cleared prerequisite for correction or an explicit `:clear`
   acknowledgement. Multiline input, EOF, and terminal closure cancel without
   saving; enter one line per setting. Raven's legacy `-Verify`/`--verify`
   inspect stored keys offline; Crow's `verify` checks MCP/provider readiness.
   If an upgrade reports a leftover `~/.raven/.env`, explain that it is never
   read at startup or during normal setup. Offer Raven's existing explicit
   import only after separate approval, in the user's own terminal, using
   the verified installed `scripts/setup-credentials.ps1 -ImportEnv` on
   Windows or `scripts/setup-credentials-mac.mjs --import-env` with the
   installed Node on macOS. Do not run import through a captured shell or add
   another importer to Crow. Import is not selected-server scoped; it may
   add other settings, and existing stored values (including clears) win.
   Have the user review pending names in that terminal, keep the original
   file while any setting remains unresolved, and delete it only after their
   explicit decision. Never read its contents, infer import completion from
   an exit code alone, or delete it for them. Linux has no import: inject
   needed values through its approved environment workflow.
   On Windows, Crow isolates Raven helper module lookup from inherited
   PowerShell 7 paths. A valid DPAPI store must not be reset for a
   `ConvertTo-SecureString` autoload failure. Retry fresh verification with
   Crow 1.0.1 before offering credential changes; see the
   [module lookup compatibility guidance](delivery-and-updates.md#windows-module-lookup-compatibility-in-crow-101)
   for separately refreshing older MCP client definitions.
3. Obtain approval for bounded read-only provider verification, then run
   `verify --confirm`. Subsequent repairs use `verify --retry --confirm`;
   successful and protocol-verified pending-client results are reusable for
   five minutes for the unchanged runtime; do not repeat pending probes.
   A fresh `verify` clears checks and client proofs for the requested servers
   before rechecking them after a restart or external credential change;
   without `--servers` this covers the whole installation. Every call
   revalidates the installed tree. Crow stores only status
   codes, timestamps, managed launch entries, and paths, never credentials,
   credential fingerprints, service URLs, or provider responses.
   Check-stage failures and proof invalidations are saved before any provider
   probe, including retries; a later timeout cannot restore invalid evidence.
   After a native import, external store repair or environment change, use
   fresh `verify --confirm`, not cached `--retry`, before client activation.
4. Repair only the failing server: `credentials --servers jarvis
   --fields JARVIS_TOKEN --confirm` replaces a token, while
   `--fields JARVIS_BASE_URL` repairs its URL. After a recorded 401, omitting
   `--fields` automatically reopens the selected group's secret fields instead
   of saving unchanged credentials without prompts. When the same selection
   includes unchecked groups or groups reporting `needs-credentials`,
   `invalid-url`, or `invalid-value`, offer their non-alias fields too. Do not
   reopen successful, permission-denied, or connectivity-failed groups as part
   of that automatic repair. Keep secrets out of arguments;
   `--fields` contains names only. Shared-group edits invalidate all affected
   servers' checks, not unrelated successes. A 401 offers credential repair;
   a 403 pauses for permission/VPN guidance rather than a token retry loop.
   Connection failures need connectivity checks. After two failed attempts,
   offer a guided repair or pause; preserve installed software and progress.
5. Once `configurationReady` is true for every installed Raven server (authenticated or explicitly
   `auth-pending-client` with successful protocol checks no older than five minutes,
   or a fresh client proof), preview and separately approve the normal
   client configuration merge. Keep scanner and hook approvals separate.
   Scoped verification leaves expired, unrequested servers pending without
   probing them; readiness still covers the entire installation.
   Applied entries are recorded per target, independently of the most recently
   installed generation, so intervening installations cannot lose replacement
   ownership. No unapproved entry is replaced. Do not edit the installed
   fragment to hide a failure or assume omitting a server removes an existing
   client entry. Pause rather than silently activating a reduced selection.
6. Reconnect affected client servers where supported; otherwise explain the
   required restart once. Then invoke a safe authenticated operation through
   each selected server in the actual client. Missing tool visibility remains
   unverified and is resumed in the next session, not reported as complete.
   Only after an actual approved operation succeeds, record its status with
   `client-proof --servers <checked-id,...> --client copilot|portable
   [--config <verified-path>] --confirm`. Include codebase-memory-mcp when
   checked. Raven servers must first pass protocol and configuration checks
   within the last five minutes;
   failed or unchecked entries cannot receive proof. Never use this command to infer or fabricate evidence from the
   helper, a config file, or process survival. It stores only a verified status
   and timestamp tied to the applied runtime and config target, not tool
   arguments or provider data. `status` and `verify --retry --confirm` resume these observations;
   fresh `verify --confirm` invalidates proofs for every rechecked server.
   This is the agent's attestation after reconnect/restart, not mechanical
   detection of which already-running client process answered.
   Observations expire after five minutes and credential edits invalidate affected
   proofs. For portable clients pass the same config path on subsequent checks.
   `ready` requires fresh client proof for every managed entry, including
   codebase-memory-mcp, bound to this installation and config target. A
   successful helper probe alone never completes setup.
   Cached proofs count only while each current managed launch definition
   matches both the installation and the recorded applied entry. Equivalent
   explicit `type: stdio` and Copilot's matching migrated `type: local`
   with string-array `tools` are accepted; tool restrictions are retained
   during approved upgrades. Unrelated config edits do not discard
   matching proofs. Changed or missing entries remain pending. Missing or
   malformed configuration cannot establish client readiness; unreadable or
   malformed files produce a diagnostic without exposing their contents.
   Verification never rewrites the client config. Repair it through the
   separately approved preview/apply flow, then reconnect and repeat the
   affected in-client checks.
   Applied ownership records include the explicitly selected client kind.
   Cached proofs apply the migrated `local` allowance only for recorded
   Copilot clients, never portable clients or older records with no kind.
   Older records still validate exact or `stdio` entries; separately apply
   the configuration or record a fresh approved in-client check with the
   selected client to establish the kind. Changing a recorded kind requires
   a separately approved apply and clears prior proofs.

## Verification limits

Process survival is not MCP readiness. The Raven helper performs bounded MCP
initialization and tool discovery and uses only explicitly designated
read-only health tools whose read-only annotation is present. It discards
provider data and never runs scans, writes, or arbitrary advertised tools.
Jarvis authenticates while establishing its proxy connection. Other servers
without a suitable safe probe return `auth-pending-client`, not success.
RFC Buddy search changes a baseline and must never be used as an automatic
verification call; verify it only as a separately approved real user operation.
SonarQube Cloud organization-specific checks and Jenkins browser/SMSESSION
authentication are also completed in the client, not a headless health probe.

Environment overrides are reported by key name only. The tool process and
future GUI client may have different launch environments; an in-client check
is authoritative. Never silently remove or override intentional environment
credentials. An unreadable credential store blocks entry without replacing it.
If a supported local terminal is unavailable, report that prerequisite and
retain the installation; never collect secrets through a captured shell.
Missing stores need initial entry; unreadable stores must be preserved and
unlocked or recovered, never overwritten automatically. `credential-store-busy`
means wait for the writer; remove a stale lock only after confirming its owner
has exited. `credential-store-changed` means retry the affected fields.
`invalid-input` means retry single-line entry in the user's terminal after
cancellation without saving. `invalid-environment` requires correcting the
override in the approved launcher or secret manager, not repeating a store
edit that cannot take precedence. Run fresh `verify --confirm` after correcting
the environment.
Crow reports only allowlisted error codes and its own recovery guidance.

## Completion

Report **installed**, **client-configured**, **protocol-verified**,
**authenticated**, and **visible in client** separately for each server.
Failures, pending client probes, missing browser/SSH prerequisites, and required
restarts remain explicit open items. Rollback validates artifact integrity,
not provider availability or credential validity.
