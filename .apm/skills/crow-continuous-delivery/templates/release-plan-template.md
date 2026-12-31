# Continuous delivery release review

Use the consuming repository's explicitly confirmed existing release record
when suitable. Otherwise adapt this checklist into the confirmed service
output path. This is a review checklist, not a mandatory schema, execution
script, signed-off handoff or owner approval. Complete all applicable items;
record N/A with rationale and missing material inputs as blocking.

## Scope and output safety

- Repository, confirmed service/inventory entry, release-record path and owner:
- Request, review and readiness state: draft with open gates / required gates
  evidenced; neither is owner approval. Do not mark ready while required gates
  remain unresolved:
- Separate record authoring/static checks, target readiness and actual operator
  approval/execution evidence; configured checks do not prove approval occurred:
- Explicitly excluded work:
- Declared pipeline, script and configuration draft paths, purpose and write permission:
- Initial/final change-list comparison and preservation of human content:
- Consumption evidence for every output: controller/watcher, source repository
  and path, tracked branch/tag/revision, triggers and local watchers:
- Why writing this worktree/path cannot activate anything; evidence date and
  accountable operator confirmation:
- Confirmed nonactivating alternative, or chat-only blocker if effects unknown:

## Evidence and decisions

| Fact or decision | Source/revision and environment | Confidence | Capture/review date | Owner and unresolved limitation |
| --- | --- | --- | --- | --- |
| | | Verified / Inferred / Unknown | | |

- Changing platform/owner decisions: `last_confirmed`, `review_after` and
  triggers that reopen the decision:
- Documentation version/edition versus evidence for the actual target:
- Contradictions, unavailable evidence and their effect:

## Release identity

- Application source repository/revision, CI definition revision and run:
- Selected definition/source and actual producer binding through the run to
  published contents; missing links and historical-only evidence:
- Required build/test/security/quality results tied to that artifact:
- Immutable application image/package identity, digest and component layout:
- Migration/deployment artifact identities and digests, where applicable:
- Configuration source/revision, environment overlay and feature-state version:
- Secret-reference versions and authorized identity references; no values:
- Existing provenance/integrity verification requirements:
- Evidence that the same verified artifact is promoted, not rebuilt:

## Targets, ownership and promotion gates

- Confirmed host/runtime/version and environment sequence:
- OpenShift tier/prerequisite evidence, or actual .NET Windows VM process model:
- For OpenShift: confirmed merged `targetTier`, per-workload pod metadata,
  classification owner, accepted values and dated operator re-check under the
  [metadata gate](../modules/openshift-prerequisites.md#pod-classification-and-metadata):
- GitOps or direct owner per resource; authoritative source/revision and
  separately operated activation/reconciliation step:
- For GitOps: resolved configuration review commit, effective image-pin
  consumption, complete render-input dependencies and shared consumers:
- Actual rollout strategy and storage constraints; applicable HA decisions:
- Applicable read-only HA/solution/data decision references and limitations:

| Promotion boundary | Protected resource/check and owner | Authorized identity reference | Approval evidence, scope and validity | Rejection, timeout, overlap or missing-result action |
| --- | --- | --- | --- | --- |
| | | | | |

- Pending operator approvals and external configuration prerequisites:
- Delivery provider, CD-owned release stages/scripts and CI artifact contract:
- Combined-file root integration owner, serial edit scope and preserved peer
  build/release templates; CI-to-CD handoff for legacy release requests:
- For GitHub profile: actual CI manifest producer, fixed workflow/branch/run,
  manifest/digest binding, protected environment and fresh non-watched branch;
  human-created PR and required check result for its exact revision:
- Prior-environment rollout evidence, migration postconditions and accountable
  pre-merge approval; no inference from desired-state digest alone:
- For Azure: actual Services/Server/task/artifact support, fixed producer/run,
  protected resources/checks outside YAML and classic parity/cutover gaps:
- Jenkins deployment-job syntax remains outside this scope:

## Database route

- Database change: yes / no / unknown, with inspected scope and evidence:
- Effective startup-writer inspection evidence per the
  [foundation checklist](../modules/foundation.md#database-change-and-startup-writers),
  required even for "no"; absence of explicit migration calls is insufficient:
- If evidence-backed no: rationale; remaining database checklist items N/A:
- Otherwise, engine/version/driver and actual migration mechanism/version/edition:
- Existing configured ledger, expected starting/target state and dated evidence;
  operator baseline/drift check before execution:
- Reviewed migration/callback/hook/seed artifacts and pinned identities:
- Data-owner design and compatibility references; missing source work:
- CD-authored job/step invoking the immutable reviewed migration artifact;
  Data source owner, CI artifact producer, operator activation and
  [shared output boundary](../modules/foundation.md#establish-evidence-and-output-scope):
- Separate migration coordinator, affected database scope and bounded
  concurrency/lock controls; no serving-application/business-worker startup migrations:
- If a Java migration-only job is selected, evidence for the
  [canonical job gates](../modules/database-releases.md#java-migration-only-job);
  no automatic sync activation:
- For OpenShift: migration Job outside every app sync unit; unique approved
  attempt, no retries, bounded deadline, separate identity and retained evidence:
- Migration pod labels reviewed independently; Emerald `DataClass` placeholder
  resolved by its accountable owner. After adoption this is a release-plan and
  operator-policy gate, not a Crow automated Job-validation result:
- Application versus migration identities, least privileges and lifetime:
- Approved sequencing gates from the existing data/HA plan; consumer overlap,
  backfill/reconciliation and later destructive/contract decisions:
- Engine/statement-specific transaction and partial-commit boundaries:
- Destructiveness approval, relevant rehearsal evidence and stop conditions:
- Expected ledger/schema/data postconditions, not only exit status:
- Failure halt, operator reconciliation and reviewed safe resume/forward choice:

## Proposed sequence and verification

Reference existing runbooks/criteria rather than copying their thresholds.
These are proposed operator actions and evidence requirements, not executed
steps or permission to execute them.

| Step/runbook reference | Operator and preconditions | Pinned artifact/configuration | Observable gate and timeout | Failure/abort decision and evidence |
| --- | --- | --- | --- | --- |
| | | | | |

- Applicable readiness/warm-up, request draining and worker-coordination checks:
- Critical business-operation and integrity checks before/during/after release:
- Dependencies halted on migration failure or unknown state:
- Existing test/rehearsal evidence and remaining separately operated checks:

## Recovery decisions

- Last safe application rollback point and old/new compatibility:
- New data, events and external effects that application reversal cannot undo:
- Reviewed forward-recovery option and accountable decision owner:
- Separately approved reverse migration, if safe; otherwise reason excluded:
- Where restore is required: operator, backup identity/freshness, relevant
  restore rehearsal, accepted recovery objectives and write/quiescence gate:
- Cross-store/external-effect reconciliation and post-recovery verification:
- Remaining risk, escalation and operator activation boundary:

## Validation and open items

- Trusted local static validator/linter identities, versions and inspected
  behavior; authored inputs checked and no remote/plugin/code execution:
- Commands actually run, results and unavailable checks:
- Authored/static-checked versus operationally unverified work:
- Blocking items, owner, required evidence/decision and affected outputs:
- Advisory and explicitly deferred items, owners and revisit dates:
- Offered review route and actual release-record path; this record is not
  consumer acceptance, owner sign-off or deployment authorization:
