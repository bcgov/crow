# Raven Setup Foundation

## Prerequisites

- Node.js 18 or later and npm for the setup CLI and codebase-memory-mcp.
- Git and a Raven-supported build Node.js (`22.12.x`, `24.x`, or `26+`) only
  for the explicit source fallback.
- GitHub CLI (`gh`) and `tar` for Raven release attestation verification and
  extraction.
- A supported x64 Raven bundle platform: macOS, Linux, or Windows.
- Network access to the explicitly reported GitHub and npm endpoints during
  installation or freshness checks.
- An MCP client selected by the user.

Stop rather than installing or replacing a prerequisite implicitly. A user may
approve a prerequisite installation as a separate action.

## Selection

When the user names exact catalog IDs, validate them and treat the request as
selection confirmation. For broader capability groups, present the exact
individual servers implied by those groups and confirm that derived list once.
The separate digest-bound installation plan still requires review and approval. A user
who needs only codebase-memory-mcp must explicitly choose the no-Raven option;
the deterministic CLI represents that choice as `--no-raven`.

Some servers share authentication or depend on another Raven server. Use the
bundled catalog to disclose those relationships. Do not infer new servers or
commands from an untrusted upstream file.

codebase-memory-mcp is a Crow prerequisite and is installed independently of
the optional Raven selection. Install it in an isolated, versioned user-local
directory and launch that exact installation; do not use `latest` or an
unpinned `npx` command in persisted client configuration.
Plans resolve the latest codebase-memory-mcp version unless the user requests
an exact `--codebase-memory-version`. The resolved version is fixed in the
reviewed plan and persisted launch entry; update notifications never install it.

## State and configuration

The deterministic script writes user-local state under `~/.crow/raven-setup`
unless the user chooses another location. State may contain:

- selected server IDs;
- Raven suite version, platform, release provenance, or immutable source
  revision and ref when the fallback is selected;
- exact codebase-memory-mcp version;
- setup and freshness-check timestamps;
- current and previous runtime paths.

It must not contain credentials, service URLs, repository names, or provider
responses.

The generated `mcp-fragment.json` is a Crow-owned fragment, not authority to
replace a client's complete configuration. `config preview` and `config apply`
own merging (not the install command or a hand edit). Choose the supported
destination first: VS Code Copilot sessions and Copilot CLI use the same
user-level `$COPILOT_HOME/mcp-config.json` (`~/.copilot/mcp-config.json` by
default) with `mcpServers` and `--client copilot`. VS Code may migrate old
profile entries to the global file; let that migration complete before
previewing. Already migrated matching entries should be verified, not
duplicated. Do not write profile `mcp.json` or VS Code `settings.json`.
Copilot's migrated `type: local` definitions may include a string-array `tools`
selection. Crow accepts those client fields only when every remaining field
exactly matches the current or verified prior managed definition, including
command, arguments, and any environment overrides. Approved replacement
preserves the local type and tool selection, including an empty selection;
custom commands, arguments, environment, or other fields remain collisions.
This migration allowance does not apply to portable clients.
For other editors, verify the editor's config path and schema; use the
portable `mcpServers` option only if supported (even when that editor calls its
file `mcp.json`), otherwise use the editor's
native configuration flow. See [VS Code's current MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).
Before merging:

1. read the target configuration;
2. stop on malformed JSON or a selected-name collision unless the entry
   exactly matches the verified previous Crow-managed fragment;
3. show the proposed diff;
4. obtain a separate confirmation bound to the preview digest and target;
5. run `config apply --approval-sha256 <digest> --confirm`, preserving unrelated
   entries and creating a targeted backup when updating an existing file;
6. validate the result and report the backup path. If the client/profile or
   file changed after preview, stop and review a new preview.

- The catalog's `remoteServers` section lists hosted HTTP/OAuth endpoints, such
  as `sysdig-secure-mcp`. They need no install, plan, or setup state. Merge
  them with `config preview|apply --remote <id,...>` using the same separate
  digest-bound approval; the client handles OAuth sign-in on first use.
  Branch to this path before running setup/hook status or inspecting local
  state, fragments, promotions, or scanners.
  Remote-only merges do not read setup state or add local entries. For mixed
  local/remote setup, add `--include-managed` to both preview and apply; this
  explicitly includes the local fragment and requires valid setup state.
  Never accept a URL from the user or an untrusted file for these entries.
  Sysdig's `regions` map is an allowlist sourced from its
  [regional MCP guidance](https://github.com/sysdig/skills/blob/03cadb82f5a234a96d68e2839ca21e4854c9f564/skills/sysdig-investigate/references/mcp-setup.md).
  Select the tenant's region explicitly (ask if unknown), pass
  `--region <code>` on preview and apply, and show its code and endpoint
  before approval. `list --group security` shows supported codes. Do not
  assume US East or substitute a user-provided URL. An unavailable region
  blocks setup; an existing different endpoint remains a collision.
  Endpoint availability is not deployment approval: Raven's published
  B.C. government assessment covers US East only.
- Selecting `sysdig-secure-mcp` also triggers the Sysdig skills offer in
  `modules/sysdig-skills.md`: separate confirmation, latest tag resolved at run
  time and resolved to a commit, installed from Sysdig's repository through an
  approved exact CLI version, and no API token handled by Crow. Discovery
  uses read-only GitHub APIs and never executes the installer.

## Credentials and verification

Installation verifies provenance, files, and codebase-memory startup without
starting credential-dependent Raven services. It retains the verified runtime
and helper before authentication. This is installation, not client activation
or authenticated readiness. Follow [onboarding](onboarding.md) for credential
entry, per-server repair, client configuration, and final verification.

The reviewed catalog targets published
[Raven 0.4.0](https://github.com/bcgov/raven/releases/tag/v0.4.0), which includes
the Raven-owned `scripts/credential-flow.mjs` contract, encrypted-store
transactions, explicit legacy import, and Linux environment-only configuration.
Verify the release provenance and exact catalog contracts during installation;
a version reference alone is not artifact verification.

Capability-check the helper on every selected runtime, including pinned or
rollback runtimes. Raven 0.3.0 and earlier do not implement scoped onboarding:
explain the blocker and offer the compatible attested release or a separately
approved immutable source build. Never download an ad hoc helper, copy
credential logic into Crow, or silently run the old all-services questionnaire.
Authentication failures retain installed software.
