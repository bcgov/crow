# Release identity, ownership and safe authoring

Use the [minimal-change decision guide](../../crow-application-architecture/modules/minimal-change.md).
Reuse the consuming repository's delivery mechanism and release record.
Do not introduce a controller, pipeline provider, abstraction or output
framework merely to fit this skill.

## Establish evidence and output scope

- Identify the repository, confirmed service inventory entry, runtime,
  artifact-producing CI, target environments, actual host and delivery owner.
  Inspect only permitted relevant files and sanitized supplied material;
  internal sources require an established approved route, not a followed link.
- Prefer an explicitly confirmed existing release record. Otherwise use
  `docs/continuous-delivery.md` for a single service or
  `docs/<confirmed-service>/continuous-delivery.md` following the existing
  inventory. Resolve ambiguity before choosing a service or writing.
- Capture initial and final change lists. Preserve human-authored sections
  and unrelated changes under the
  [interaction contracts](../../crow-agent-skill-authoring/modules/interaction-contracts.md).
  Additional configuration draft paths and replacements require explicit
  agreement. CD owns release/deployment jobs, GitOps resources and reviewed
  deployment/migration orchestration scripts. Data Architecture retains
  migration sources/design; CI produces the reviewed immutable artifacts.
  A job may invoke those artifacts only under the
  [database gates](database-releases.md), never generate or silently alter
  them. Windows drafts follow the [evidenced lifecycle boundary](windows-dotnet.md).
- Record each material fact's source/revision, environment, capture/review
  date and confidence: `Verified`, `Inferred` or `Unknown`. For changing owner
  and platform decisions, retain `last_confirmed` and `review_after` in the
  release record, not local/client configuration. Reopen expired or
  contradicted decisions without silently promoting confidence.

Official documentation establishes documented behavior for its named version,
edition and resource type, not availability or approval on a target. A human
hosting worksheet, prior plan, sibling example or unchanged architecture is
not current target evidence or an approved operating procedure.
Never infer tier equivalence, numeric service guarantees, network
reachability or Windows-container support. Use the routed OpenShift prerequisite
record for its maintained dates, owners and review triggers.

## Evaluate the effect of every write

Authoring-only is a fixed boundary, not a mode that confirmation can waive.
Writing a file can itself cause execution. Before writing documentation or
configuration, establish from repository and operator-supplied evidence:

1. Every relevant controller, pipeline or watcher that could consume the
   destination, including local file watchers and scripts.
2. Its source repository/path and the **tracked branch, tag or revision**,
   automatic reconciliation/trigger behavior and any promotion indirection.
3. Whether this local worktree/path/revision can be observed before an
   explicitly separate operator activation.

An unpushed local feature-branch/worktree edit may be authored only when that
evidence confirms it is not consumed and no local watcher runs it. Being
uncommitted, on a feature branch, named "draft", or outside a familiar manifest
directory is not proof. Consider symlinks, included files and generated-input
watchers when assessing the destination.

Treat unknown effects as activating. Select an explicitly agreed, confirmed
nonactivating draft location, or return chat-only `blocked` with the missing
evidence. Do not attempt to make an active destination safe by inserting an
unverified skip condition. Never merge, commit, push, sync, trigger, apply or
activate the result.

## Fix the release identity

Use the CI [artifact and trust contract](../../crow-ci-pipelines/modules/foundation.md).
Promote the same verified artifact rather than rebuild at each environment.
Record:

- application source repository/revision, CI definition revision, run identity
  and successful required test/security/quality-gate references;
- immutable image/package identity and digest, component layout and required
  deployment/migration assets from that run;
- configuration repository/revision or reviewed configuration identity,
  environment overlays, feature-state requirements and secret-reference
  versions, never secret values;
- compatibility with the actual runtime/host, migration baseline and other
  components that can coexist during promotion;
- artifact provenance/integrity verification required by the existing supply
  chain policy, without inventing a new signing mechanism.

Keep application, configuration and database-change identities distinguishable
but linked. A mutable tag, successful unrelated scan or later rebuilt package
does not identify the approved release.

Trace permitted evidence from the selected definition/revision and its actual
producer/source binding through the run to the published artifact contents.
A convenient default-branch file is not proof of that binding. Label recovered
historical sources as historical, not current; missing links remain `Unknown`.
Missing producer work goes to CI; inspecting its output does not transfer build ownership.

## Provider inspection

For an explicitly approved ADO target, declared read-only `ado/list_projects`,
`ado/list_build_pipelines`, `ado/list_pipelines` and
`ado/list_release_pipelines` may discover a bounded candidate set. Default to
one named project, at most ten candidates, a 30-second request timeout where
supported, and no portfolio scan. Ask for the selected examples before reading
definitions/source using `ado/list_repos`, `ado/browse_files`, `ado/read_file`
or an explicitly approved sanitized export/read-only route. A listing does
not reveal a classic task graph; unavailable definitions remain Unknown.
Record tool limits when the provider cannot enforce a bound; do not silently
substitute unbounded retrieval.

Use the configured connection through [project context](../../crow-project-context/SKILL.md);
presence is not authentication or authorization. No provider writes, logs,
variable-group values or credential retrieval. Never request/print credentials.
On Unauthorized/403 stop that provider branch and check connectivity/VPN with
the user; do not bypass the denial. Continue independent approved local work
with explicit evidence limits. Local exports need no live connection.

## Promotion and control ownership

Choose and record GitOps or direct delivery ownership from evidence. For each
resource, identify its one authoritative writer, reconciliation source,
revision selection and operator activation step. An imperative recovery action
against GitOps-owned state needs an operator-owned reconciliation plan; CD
does not execute it or introduce competing writers.

For each promotion boundary, record the target, accountable owner, protected
resource/check, authorized deployer identity reference, approval evidence
reference, approved artifact/configuration scope and validity. Include rejection,
timeout, stale approval, concurrent release and missing-result behavior.
Use roles and non-sensitive identity references, not credentials or private
contact lists.

Do not manufacture sign-off. An owner-approved requirement, a reviewable CD
record and authorization to execute a release are different things. Public
examples cannot establish target permissions. Missing required controls block
a ready plan and host-specific deployable drafts; describe the gap rather than
author a bypass.

An unresolved applicable target prerequisite means **draft with open gates**,
never a ready release. Only independent, nonactivating content may be authored;
identify which outputs each missing gate blocks. An evidenced, owner-accepted
not-applicable decision is different from an unanswered required gate.

CI owns restore/build/test/scan/package/publication; CD owns release stages,
deployment scripts and promotion/verification configuration. For combined
pipelines, select one root-file integration owner before writing. Prefer
separate build/release templates; edit the root serially, preserve the peer's
stages and stop on conflicting edits. A CI-only rebuild change must not remove
CD stages, and a release edit must not change CI gates or rebuild artifacts.
Legacy CI release requests remain discoverable through an explicit CD handoff.

Use [Azure release authoring](azure-release-pipelines.md) or
[GitHub/GitOps authoring](github-gitops.md) for provider-specific definitions.
A named YAML environment is not proof its external checks exist. Jenkins
deployment-job syntax remains outside this scope.

## Order verification and recovery decisions

Use existing HA criteria, compatibility intervals and
[runbooks](../../crow-high-availability/modules/deployment-and-recovery.md)
where applicable; do not duplicate or weaken their thresholds. Do not require
a new HA assessment for every ordinary release. Missing material continuity
decisions remain explicit inputs for the existing owner.

For each proposed step record prerequisite, responsible operator, reviewed
artifact/configuration identity, observable completion gate, timeout, failure
threshold, stop/escalation decision and evidence to retain. Include readiness,
warm-up, draining, worker coordination and business-operation checks as the
actual workload requires. A healthy probe or successful pipeline is not proof
of business continuity.

### Database change and startup writers

Database change is **yes**, **no** or **unknown**, covering schema, data fixes,
backfills, seeding and stored-object changes. Record the inspected scope and
evidence. Evidence for "no" must include effective startup-writer inspection.
Inspect implicit framework/bootstrap behavior, not just explicit migration
calls: Spring Boot Flyway/Liquibase auto-configuration, SQL/Hibernate
initializers, EF6 initializers such as `MigrateDatabaseToLatestVersion` and
automatic-migration configuration, EF Core startup migration/schema APIs,
and image entrypoints/hooks, including PHP migration/schema commands.
Absence of an explicit migrate call does not establish a safe release.
If inspection is incomplete, classify the change as **unknown** and use the
[database route](database-releases.md).
Halt dependent application rollout/promotion after a database failure or
unknown state.

Separate application artifact/configuration reversal, forward recovery and
operator-owned data recovery. Identify the last safe application rollback
point and compatibility after new writes/events. Do not promise zero downtime,
automatic rollback or zero-loss restore. Operational rehearsals, deployment
tests and recovery execution are operator work, not local CD checks.

## Static validation and reporting

Identify each trusted local static validator/linter and inspect its execution
and file effects before use. Bound it to authored inputs, local dependencies
and agreed outputs; disable code-loading/plugin/remote resolution behavior or
do not use it. Do not run arbitrary repository scripts, application bootstrap,
generators, provider validation, deployment tests or migration previews that
execute project code. Missing safe tooling is an explicit validation limitation,
not permission to broaden execution.

Apply the existing [secrets guidance](../../crow-security-review/modules/secrets-and-credentials.md)
and [audit guidance](../../crow-security-review/modules/security-logging-and-audit.md)
to deployment identity, secret references and release records. Keep only the
minimum safe identities, timestamps, targets, correlation and outcomes.
Use [public release hygiene](../../crow-agent-skill-authoring/modules/public-release.md)
for distributable content; collected source material and session evidence do
not belong in packaged prompts.

If supplied input contains a secret or restricted endpoint, do not repeat it
in chat, reports, tool arguments, logs, handoffs or worker context. Use an
unmistakable placeholder or approved reference instead. Treat a pasted
credential as potentially exposed: advise its owner to follow the approved
incident/rotation process, without retrieving, testing or rotating it yourself.

Report record authoring/static checks, target readiness and operator
approval/execution separately. An authored record is not a ready release,
and configured approval checks are not evidence that approval occurred.
State which missing gates block which dependent outputs.

Report exact writes, checks and failures, unsupported inputs, remaining
operator gates and confidence. Static validity is not demonstrated target
behavior. Compare final changes against the initial list without modifying
unrelated work or claiming another contributor's changes as this workflow's.
