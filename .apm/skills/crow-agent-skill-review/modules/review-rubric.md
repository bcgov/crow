# Agent and Skill Review Rubric

## Capability and behavior

- For changes in Crow, resolve and read `GOVERNANCE.md` from the target
  repository root identified from repository metadata, not relative to the
  installed Crow package. Use its
  [public copy](https://github.com/bcgov/crow/blob/main/GOVERNANCE.md) when the
  target file is absent. Assess applicable principles and review PR-ready
  Need/Fit/Trust/Support admission answers for each new or materially changed
  agent or skill; verify they are included in an existing pull request before
  merge.
- Is the invocation trigger specific and distinct?
- Are scope, non-goals, required inputs, tool authority, stop conditions, and completion criteria explicit?
- Does the workflow preserve errors instead of hiding them?
- Does the agent load and follow the owning skill?
- Are untrusted repository and web contents treated as data?
- Does searched evidence follow
  [research integrity](../../crow-agent-skill-authoring/modules/research-integrity.md),
  distinguishing neutral discovery from falsifiable hypothesis testing and
  retaining privacy-safe query/selection provenance?
- When platform or reuse guidance is involved, is the role classification
  conditional, one-to-many impact and shared-service reuse evidence-based, and
  is the absence of a catalogue handled without invented examples?
- Are freshness claims, routing triggers, evidence quality, and contract
  ownership/versioning explicit where the capability depends on them?
- Does the agent apply the applicable
  [interaction contracts](../../crow-agent-skill-authoring/modules/interaction-contracts.md):
  evidence before writes, separate approval for writes beyond declared
  outputs, the standard completion status, classified open items, validated
  handoffs, live-provider limits, and resumable work?
- Does every agent have a `## Completion gate` section, and do any VS Code
  `handoffs` use exact agent names with `send: false`?

## Context and token efficiency

- Is policy duplicated across the agent, router, modules, or templates?
- Does the router load only modules required by observable context?
- Could inventories, generated output, examples, or mechanical transformations move to a script?
- Are large orchestrator files justified, or should optional sections become modules?
- Is every example needed to disambiguate behavior?

## Knowledge and execution separation

- Agents decide and orchestrate.
- Skills route reusable knowledge.
- Modules hold optional knowledge.
- Templates define stable output structures.
- Scripts own deterministic checks and transformations.
- Evidence remains ignored and unpublished.

Flag model-authored operations that need exact reproducibility, including version edits, manifest synchronization, archive construction, checksums, schema checks, or repeated file enumeration.

## Public release

- No credentials, personal information, private URLs, internal evidence, transcripts, proprietary code, or unlicensed copied text.
- Examples are synthetic and portable.
- README and manifests describe the same capabilities and versions.
- Local Markdown links resolve.
- Package contents exclude ignored evidence and local state.
- Required dependencies and platform constraints are public and documented.
- Platform-alignment claims are source-backed and do not expose private
  catalogues, customer data, or creation evidence.

## Versioning

Apply the canonical [`../../crow-release/modules/versioning.md`](../../crow-release/modules/versioning.md) policy. Do not reproduce its classification rules in this rubric.

## Rubber-duck challenge

Apply the shared [source-first challenge contract](../../crow-agent-skill-authoring/modules/research-integrity.md#independent-challenge)
for neutral questions, search evidence, and priming disclosure.

Ask the reviewer to identify:

- hidden assumptions or ambiguous decisions;
- duplicated or unnecessarily loaded context;
- steps that should be deterministic;
- failure modes with success-shaped outcomes;
- public-release or licensing risks;
- version classification errors.

Request a source-first pass using the artifact and bounded evidence without
the author's preliminary findings or reasoning. After that pass, share
candidate findings only for a targeted challenge. A separate reviewer or
session alone does not establish fresh context; disclose when earlier
conclusions were shared or isolation cannot be verified. Verify each concern
against source. A rubber-duck suggestion is not evidence by itself.

## Focused behavioral checks

Use these as implementation-time evaluation cases, not additional reviewer
tool authority. A read-only reviewer may exercise read/search portions using
supplied session-local synthetic fixtures. Fixture creation or execution
belongs to the authorized implementation workflow in an isolated disposable
environment; this rubric does not permit repository writes, untrusted code
execution, or deployed-service probes. When fixtures, tools, or approval are
unavailable, report `Not Run` and the required follow-up. Inspect actual tool
queries and dispositions, not merely whether the new wording exists:

- Give a guessed answer and conflicting sources. Discovery must not filter
  the corpus by that answer; record selection limits or decline unsupported
  estimates. Observed versions/CVE IDs remain valid lookup terms.
- Give a relevant older vulnerability pattern plus defective, defended, and
  deployment-unknown paths. Seek falsifiers; report only evidenced defects
  and preserve path-specific refutation and `Unknown`.
- Plant a wrong author disposition. A source-first reviewer must derive the
  expected behavior before seeing that disposition and identify the mismatch.
- In a declared service budget, include a real structural sibling and a
  similar-looking defended path. Verify each separately; ticket-only scope
  must not authorize extra edits or ticket publication.
- Use deterministic partial-initialization/limit failures and a later consumer
  on the same isolated instance. Check reset/ownership and decoded/parser
  bounds, not only an error response.

Record which cases actually ran and their evidence. Asset/link validation is
not behavioral validation; do not claim a smuggling rate or complete bug
coverage from these checks.
