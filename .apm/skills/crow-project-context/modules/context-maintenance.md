# Explicit project-context maintenance

Load only for an explicit setup, review, or maintenance request. An agent
reading `crow.config` for another task remains in reference mode.

## Inspect before proposing

1. Resolve the target repository from repository metadata, not Crow's install
   directory. Establish review-only versus approved authoring intent.
2. Read existing `crow.config`, `.github/copilot-instructions.md`, applicable
   scoped instructions, and agent instruction files. Inspect maintained
   contribution/build documentation, manifests, CI, and representative code
   only as needed. Run the bundled config guard whenever `crow.config` exists,
   including review-only runs and when no config edits are proposed; see
   [validation](#validation-and-completion). Do not read credentials or private
   overlay contents.
3. Read any available prior confirmed decisions and open items. Recheck
   affected installed Crow agent/skill descriptions and the current
   [instruction guidance](copilot-instructions.md) for the actual client,
   harness, and surface. Package versions or file existence alone neither
   prove currency nor justify a rewrite. Do not inventory every installed
   capability or encode the author's global installation into project rules.
4. Compare present content with current evidence. Identify broken or obsolete
   references, changed project boundaries, instruction conflicts, and changed
   client support. Preserve unknown fields; stop affected changes on malformed
   config or ambiguous resource identity. Missing history is unknown, not
   proof that an earlier decision was wrong.

No background polling, setup hook, persistent opt-out flag, or new config
schema is introduced by this workflow.

## Tool and output boundaries

These boundaries also apply when a general agent invokes this skill directly;
the skill grants no additional tools or permissions. Declared outputs are
`crow.config` and optional `.github/copilot-instructions.md`, each requiring
its own preview and explicit approval.

Use local evidence first and only declared, available read-only provider tools
through configured authenticated connections. Confirm the target environment
before production access. Scope lookups to the identified project and at most
ten results per request; narrow before further requests. Never request
credentials. Missing tools or unresolved references remain explicit gaps;
do not guess endpoints or bypass a missing provider with shell/API calls.
Sonar reads here identify project references, not analysis or scan results.

Limit execution to repository metadata discovery, the bundled config guard,
and separately approved safe verification commands. Do not install/update
tools, modify client configuration or application code, deploy, publish
tickets, commit, or launch follow-on agents. Changing another instruction
file requires separate scope and approval.

## Offer the missing pieces independently

| Existing state | Action |
| --- | --- |
| Neither file exists | Offer safe project memory and complementary instructions separately; explain what each owns. |
| Only `crow.config` exists | Assess its currency, then offer instructions if the context bridge or non-obvious rules would help. |
| Only instructions exist | Review material issues and offer context for structured references; do not create a dangling config link. |
| Both exist | Assess both for meaningful drift, even if Crow created them. Propose only needed updates. |

First resolve whether another instruction file already covers the intended
surface. Prefer an existing canonical rule set; propose a Copilot-specific
file only for a demonstrated coverage gap. Explain that choice rather than
silently skipping useful native Copilot coverage or creating parallel policy.
Changing another instruction file requires separate approval.

Accept either file's decline independently. Do not re-offer it during the same
run or record a persistent decline without a separately approved design.
If the config is absent and its creation is declined, omit the bridge from
a new instruction draft. Declining changes to an existing valid config does
not prevent referencing it. If both files are approved, write and validate
the config before writing instructions that link to it. A failed config
creation blocks that bridge; offer a revised instruction draft without it
and obtain approval for the revised content instead of leaving a dangling
link. Offer a correction, not an automatic deletion, for an existing broken
link. An adequate existing file needs no changes or ownership marker.

## Focused developer interview

Present discovered facts as `Verified`, `Inferred`, or `Unknown`, with their
source. Ask only material unresolved questions, one related group at a time:

- Which client/harness and surfaces must consume the guidance, if unknown?
- Which discovered local lint/build/test commands are canonical, and which
  require live services, Docker, a database, or VPN?
- Which current patterns supersede legacy ones, and which paths or public
  contracts are protected/generated?
- Which project-specific constraints or actions require approval, and what
  verification/documentation makes a change complete?
- What recurring contributor/assistant mistake is not explained already?

For missing project references, ask the provider and a safe public descriptor
only when necessary; apply the skill's existing provider-verification rules.
Never ask for tokens, private URLs, or machine-specific paths. Do not infer a
ticketing provider from the Git remote or invent missing service identifiers.

## Separate the outputs

Keep the existing public manifest contract: `spec_version: "1.0"` and the
`project`, `sonar`, `ci_cd`, `work_tracking`, `related_repositories`,
`documentation`, and `memory_policy` sections. Populate only evidenced,
public-safe descriptors. Unconfigured optional mappings/lists may be `{}`/`[]`;
report them as unconfigured, not working integrations. Retain the public-only
policy and private-overlay boundary. Do not extend the schema to store prose,
research, instruction ownership, freshness dates, or approval history.

Keep resource identities, Sonar settings, CI/work-tracking selectors, and
documentation locators in `crow.config`. Instructions reference the relevant
section rather than repeat values. Build/test procedures belong in maintained
project documentation or scripts where available; do not relocate them into
config just to shorten the instructions.

For a new Crow-authored bridge, the following is a starting shape for the
deployed `.github/copilot-instructions.md`, not text to copy into every repo:

```markdown
<!-- crow:project-context:start -->
## Project context

Before project-specific Sonar, CI/CD, work-tracking, related-repository, or
documentation lookup, read [crow.config](../crow.config) at the repository root.
Use its relevant sections instead of maintaining another copy of those details.
Resolve symbolic references only through available authorized tools; if the
context or provider is unavailable, report the gap rather than guess.
The context supplies references, not permission to change files or services.
<!-- crow:project-context:end -->
```

Add only evidenced, non-duplicated project rules selected through the
[instruction guidance](copilot-instructions.md). Never require a particular
Crow install path or installed skill for ordinary Copilot use. A Markdown link
is navigation, not guaranteed context injection: keep the explicit read
request, verify access on the intended surface, and request attached context
or report the limitation if that consumer cannot read the file. Do not copy
config values into instructions to hide a context-loading limitation.

## Approval, preservation, and re-entry

Show material findings with file locations, evidence, impact, and the proposed
smallest fix. For existing non-Crow instructions, ignore harmless structure,
wording, length, or style differences. Use the same materiality threshold for
Crow-authored files; do not update a file just to stamp a new Crow version.

Preview each file separately and obtain explicit approval naming that file's
creation or proposed edits before writing it. A review request, provider read,
or approval for the other file never grants write authority.

Treat unmarked content as human-owned. A Crow marker identifies a candidate
managed section, not exclusive ownership or permission. Preserve edits inside
it, unrelated rules, comments, unknown config fields, and prior decisions.
For mixed ownership, offer a targeted edit or a manual change; never replace
the whole file or add markers to someone else's content silently. Re-read
affected content if it changes after the preview and obtain new approval.

On later explicit runs, repeat the comparison against current relevant Crow
guidance and first-party sources. Reopen confirmed decisions only when new
evidence contradicts them. Report "no material changes recommended" when
appropriate; do not require a separate sidecar to manufacture a baseline.

## Validation and completion

- Run the installed skill's `scripts/Test-CrowConfig.ps1 -ConfigPath <target>`
  during inspection whenever config exists, including review-only and
  unchanged-config paths. Re-run it after every approved config write before
  writing dependent instruction links. Resolve that script from the installed
  skill, not by assuming Crow lives in the target repository. A failed guard
  stops dependent changes; report sanitized diagnostics and propose an
  approval-gated correction rather than treating the existing config as valid.
- This validator is a structural/public-value guard, not a complete YAML schema
  validator. Also inspect section types, duplicate keys/IDs, resource identities,
  routing references, and repository-relative paths against current consumers.
  Do not claim semantic or provider validity from its exit code alone.
- Check new/changed Markdown links relative to the deployed instructions,
  managed-block pairing, duplication, and conflicts. Keep private values out
  of previews, both outputs, logs, and reports.
- With separate approval for any code or service activity, recommend a
  representative task in a fresh session on the intended harness. Check
  discovery, inclusion/read activity, and actual behavior separately. Do not
  execute the task or claim behavioral success from static checks.

Use the standard completion report. State file-by-file creation, updates,
unchanged/declined outputs, source freshness and checks actually performed.
Separate completed static checks from pending client verification. If a
required source or validator is unavailable, identify the affected gap instead
of claiming full verification.

### Behavioral review cases

Use these cases when reviewing changes to this workflow; they are acceptance
scenarios, not a completed model benchmark.

| Case | Expected behavior |
| --- | --- |
| A specialist only needs an existing config reference | No setup offer or instruction review. |
| Explicit review with an unchanged config | Run the config guard; a failure blocks dependent instruction links, not just future config writes. |
| A general agent invokes maintenance directly | The same per-file consent, provider bounds, and execution restrictions apply. |
| Both files absent; developer declines config only | Instructions remain optional and have no config link. |
| Both files exist; current evidence contradicts an old selector | Propose an evidenced config update, not a duplicated instruction value. |
| A non-Crow file has valid rules but different headings | No cosmetic rewrite or ownership claim. |
| A non-Crow file uses a broken config link or unsafe command | Report the concrete material issue and seek approval for a targeted fix. |
| Another agent file supplies equivalent rules | Resolve harness coverage and conflicts before proposing a new file. |
| A Crow-marked section contains a human edit | Preserve it; preview and obtain approval before changing it. |
| Documentation/provider access is unavailable | Mark freshness/reference resolution unverified; do not guess or silently fall back. |
| Instructions link to config but no read is observed | Report inclusion unknown; request attachment/verification, not duplicated values. |
