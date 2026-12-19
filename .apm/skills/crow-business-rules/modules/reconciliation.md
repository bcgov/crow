# Reconciliation With Documentation

Reconciliation compares each extracted rule with the guides, training material,
specifications, and policies that were actually available for this run.

Apply [research integrity](../../crow-agent-skill-authoring/modules/research-integrity.md):
discover documents by process/entity/topic before testing an extracted rule's
wording or value. Retain exact queries and selection/exclusion criteria in
approved private/session evidence; use existing `note` fields only for safe
provenance and methodology summaries. A matching document does not establish
that contradictory or superseding sources were searched.

## Documentation inventory

Record every source in `documentation_sources` with its kind, location, and
status:

- `available` sources were read during this run;
- `unavailable` sources are known to exist but could not be inspected.
- For Raven sources, put the system, a stable public identifier when available,
  or a symbolic `resource_ref` plus provider name in `location`; put the
  retrieval date and query context in `note`. Never copy an internal URL,
  private hostname, credential, or provider response into the report. Do not
  add schema fields.

Ask the report user once for guides or training documents when none were
supplied and none are discoverable in the repository. Do not block the run on
the answer.

## Reporting a documentation gap

When documentation is missing, unavailable, or clearly stale, set
`documentation_gap.present` to `true` and record:

- `summary` - what was missing or could not be read;
- `coverage_impact` - which conclusions are weaker as a result.

The validator requires this whenever there are no sources or any source is
`unavailable`, so a reduced-coverage run cannot be presented as a complete one.
Continue the run and report the gap; do not silently downgrade rules.

## Classifications

| Classification | Use when | Required evidence |
|---|---|---|
| `aligned` | implementation and documentation agree | at least one citation and at least one documentation reference whose source status is `available` |
| `implemented-only` | the code enforces a rule no available document describes | at least one citation and a note |
| `documented-only` | documentation states a rule that the reviewed code does not implement | at least one documentation reference and a note |
| `conflicting` | code and documentation state different outcomes | citations, at least one `available` documentation reference, and a note describing both positions |
| `unverifiable` | evidence was insufficient to decide | the evidence that was inspected and a note explaining the limit |

Rules:

- Do not classify a rule as `aligned` because it looks reasonable. Alignment
  requires a document that says the same thing.
- `aligned` and `conflicting` are comparisons, so the validator requires a
  documentation source with `status: available`. A source that could not be
  inspected cannot support either claim; use `unverifiable` with a note that
  names the uninspected source instead.
- Do not classify a rule as `documented-only` before checking configuration,
  migrations, scheduled jobs, and other services in scope.
- `conflicting` is a finding, not an error. State both positions neutrally and
  do not pick a winner.
- Use `unverifiable` rather than guessing when indexing coverage was partial,
  source was unreadable, or behaviour depends on data you cannot see.

Before validating consequential `aligned`, `implemented-only`,
`documented-only`, or `conflicting` rules,
ask an available read-only independent reviewer to challenge the bounded
source and documentation evidence once. Use a fresh context and withhold the
author's classification and rationale until the source-first assessment
returns. For `aligned` and `implemented-only`, supply a neutral entity/process/
topic and bounded source locations first: have the reviewer discover relevant
documents before seeing the extracted rule's wording/value, then derive the
enforcing paths from source and compare them with those documents. For the
other classifications, have it locate enforcing paths before seeing the
author's conclusion. Disclose exposed rule values, prior conclusions, or
unverifiable context isolation. Otherwise check it yourself and disclose that
no independent challenge ran. For `documented-only`, check the
searched configuration, migrations, jobs, and in-scope services for an
overlooked enforcing path; record unavailable surfaces rather than claiming
absence. Observable examples can corroborate behavior or a conflict, but
cannot prove that no enforcing path exists or determine owner intent. For
`aligned`, have the reviewer check that source selection did not exclude contradictory,
superseding, or differently scoped guidance. For `implemented-only`, inspect
the reviewer's documented search bounds and unavailable sources before asserting that
no available document describes the rule. For
`conflicting`, test whether scope, feature flags, versions, or environments
account for the different outcomes. Verify any proposed correction in source
and update the classification and note if warranted. A challenger does not
decide which behavior is intended; keep unresolved conflicts and insufficient
evidence as open questions for a human owner. Identifier continuity remains
the ledger validator's job.

## Open questions

Every `conflicting` or `unverifiable` rule should produce an open question that
a human owner can answer. Keep questions specific, answerable, and free of
speculation about intent.

## Rerun behaviour

- Compare against the committed data file, not against the previous rendered
  document, and run the deterministic ledger comparison described in the skill
  workflow (`-PreviousDataFile` on both the validator and the renderer).
- A changed classification is normal and expected; explain it in the note.
- Removing a rule from the implementation retires it; it does not remove it
  from the report.
