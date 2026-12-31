# Database release orchestration

Load for database change **yes or unknown**. This module owns only deployment
orchestration deltas. Schema/mapping/migration design and source edits belong
to [Data Architecture](../../crow-data-architecture/SKILL.md). Reuse its
[model-change guidance](../../crow-data-architecture/modules/model-change.md)
and the service's reviewed compatibility and expand/contract plan; do not
substitute a universal sequence.

CD neither executes migrations nor edits their source. A missing or unsuitable
data-change design is a blocking input for its owner, not a reason to generate
new DDL here.

## Identify the reviewed database change

Record from permitted evidence:

- actual engine/version, driver, ORM, migration mechanism/version/edition and
  configured database/schema/tenant scope; never infer these from hosting;
- application and migration artifact digests, source revision/CI run, ordered
  migration identities and expected starting/target ledger state;
- reviewed callbacks, hooks, seeding, backfills, data corrections and helper
  executables, pinned with the release rather than fetched or regenerated
  during deployment;
- affected application versions, workers, scheduled jobs and other consumers,
  along with relevant data-owner approval and compatibility evidence.

Use the mechanism's existing configured ledger as the applied-migration source
of truth. Do not create another version table. A supplied baseline snapshot is
dated evidence, not a live check; the operator must confirm the expected
baseline/drift gate immediately before execution through its own approved
process. Do not inspect a live database from CD.

If no mechanism or baseline can be established, keep database change unknown
and block dependent rollout requirements. SQL-first repositories may use their
existing reviewed, ordered SQL mechanism; do not invent a framework command.

## Coordination, privilege and execution prerequisites

For every mechanism, apply the foundation's
[authoring output boundary](foundation.md#establish-evidence-and-output-scope)
and [startup-writer inspection](foundation.md#database-change-and-startup-writers).
CD may author the controlled job/step that invokes the already-reviewed,
pinned artifact. It never executes that definition or generates migration
source. Missing material gates block the dependent definition, not merely
its eventual execution.

- Assign one controlled migration step and accountable coordinator for each
  affected database scope, separate from ordinary application replica startup.
  **No migrations at ordinary serving-application or business-worker startup
  in shared environments, including production.** Existing such startup
  migration behavior is a blocker for its
  application/data owner to reconcile, not permission for CD source edits.
- Cover concurrent pipelines, application releases, GitOps hooks, retries and
  other writers sharing that database. Record lock scope, acquisition timeout,
  cancellation behavior and owner escalation. Tool-native locks complement,
  but do not replace, release coordination or protect unrelated tools/manual
  DDL automatically.
- Separate application and migration identities. Specify only required
  database/schema privileges and approved lifetime; never request blanket
  administrator access. Store secret references, not connection strings or
  credentials.
- Pin the reviewed runner/tool/driver and artifact contents, including
  callbacks and seeds. A "preview" can load project code or connect to a
  database: documentation of such a feature does not authorize running it.
- Require explicit owner approval for destructive or irreversible changes,
  material lock/capacity impact and data corrections. Confirm prerequisite
  engine-version rehearsal evidence, expected duration and stop conditions;
  if absent, record the missing evidence rather than execute tests.

### Java migration-only job

Only for Java, an explicitly selected, separately reviewed migration-only job
may enable its intended Spring migrator as the controlled release step.
Verify that it serves no application traffic, starts no business workers and
runs no unrelated initializers; a job name/profile alone proves none of this.
All coordination, separate identity, pinned contents/callbacks, compatibility,
approval, postcondition and recovery gates in this module still apply.

CD may author this definition under the
[shared gates](#coordination-privilege-and-execution-prerequisites).
Data Architecture owns migration content, CI packages it, and the operator
activates the CD-authored job separately and explicitly. It is not a sync hook/wave or a job
automatically run from a watched source. The foundation's write-effect gate
still applies to the requirements record itself. This Java-only distinction
adds no .NET or PHP application-startup execution pathway.

### OpenShift migration-job placement

Keep migration Jobs outside the application chart and **every application sync
unit**. Manual sync of one Application does not order a Job before a Deployment
or gate rollout on migration postconditions. Use a separately controlled,
confirmed nonactivating migration draft path and an explicit operator activation.
The [Job draft](../resources/openshift/migrations/job.yaml.template) is a starting
shape, not permission to apply it.

Require a unique release/artifact-specific Job name for each approved attempt,
`backoffLimit: 0`, `restartPolicy: Never`, a reviewed `activeDeadlineSeconds`,
a distinct migration ServiceAccount and immutable reviewed migration image.
No automatic retry, hooks/waves or TTL evidence deletion before capture.
A new Job name is not permission to retry a partially applied migration.
Record the exact artifact, baseline, ledger/schema/data postconditions and
accountable approval before merging the dependent application promotion PR.
Failed or unknown state blocks that merge and rollout. A separate workflow
that would run a migration also needs verified protected environment, trusted
runner and migration identity; never add those privileges to PR validation.

## Compatibility, transactions and partial failure

Translate the existing data design and HA compatibility/runbook criteria into
release gates: which schema change may precede which application version,
when backfill/reconciliation is complete, which readers/writers may coexist,
and what authorizes a later contract/removal step. Reference the source
decisions rather than maintaining a second compatibility matrix.

For each migration/changeset and backfill step, identify transactional and
nontransactional statements, implicit commits, lock/online-DDL behavior,
already committed earlier steps and external effects. A transaction setting
does not make the entire release atomic. Engine, driver and statement details
must establish the actual boundary.

Long-running data movement needs the data owner's bounded, resumable plan,
progress checkpoints and integrity verification. Specify orchestration gates
around that plan, not a new checkpoint framework or a single long transaction.

After failure, cancellation, timeout or unknown state, halt dependent rollout
and further promotion. Require the operator to reconcile ledger and actual
schema/data state against the pinned release before choosing recovery.
Never prescribe blind retry, ledger repair, forced unlock, history deletion,
automatic downmigration or destructive database rebuild as a default remedy.
Resume only at an owner-reviewed safe point with bounded, demonstrably
repeat-safe behavior.

Success requires both the mechanism's result and the expected target migration
state plus relevant schema/data invariants. A zero exit code, released lock or
healthy application probe alone is insufficient. Keep safe status/count
evidence, not row payloads or sensitive SQL parameters.

## Mechanism-specific cautions

Use only the actual repository mechanism and its matching version:

| Observed mechanism | Orchestration consequence |
| --- | --- |
| Java with Flyway | Reuse the [Java data module](../../crow-data-architecture/modules/orm/jpa-hibernate.md), including effective `spring.flyway.enabled=false` for serving applications/business workers in shared environments. Enabled or unknown execution in those processes blocks readiness. Only the [reviewed Java migration-only job](#java-migration-only-job) has the scoped distinction above. Database-native locking coordinates Flyway nodes, not unrelated tools. Check per-migration transaction boundaries and partial DDL effects; tool/edition-specific preview or undo features are not assumed. |
| Java with Liquibase | Apply the same Java module's effective `spring.liquibase.enabled=false` check for serving applications/business workers in shared environments; enabled or unknown execution there blocks readiness. Use the same [Java-only job gates](#java-migration-only-job), not a startup waiver. Establish changelog/lock scope and stale-lock ownership. `runInTransaction` depends on engine/executor support; disabling it can leave partial changes and invalid ledger state. Match features to the installed edition. |
| PHP with Doctrine Migrations | Reuse the [PHP data module](../../crow-data-architecture/modules/orm/php-doctrine-eloquent.md). Engine implicit commits can invalidate assumed transaction boundaries. Use the reviewed DML/DDL separation and concurrency mechanism; do not infer a cross-runner mutex. |
| PHP with Laravel migrations/Eloquent | Use the actual Laravel mechanism, not an invented Eloquent deployment command. An isolated migration needs a genuinely shared lock backend; another lock holder can cause a successful exit without applying this runner's migrations. Verify the intended target state before proceeding. A force flag removes a prompt, not the approval requirement. |
| Observed EF-based .NET migrations | Additionally load the specialist [.NET migration module](dotnet-migrations.md). Do not apply EF commands to other .NET database mechanisms. |
| Other reviewed SQL/tool mechanism | Require its actual ordering, ledger, concurrency, transaction and failure contract. Route missing source/design work to Data Architecture without inventing executable steps. |

## Recovery is not application rollback

Record the last point at which the prior application artifact/configuration
can run against the resulting schema **and newly written data/messages**.
Application reversal does not undo migrations, data changes or external
effects. Reverse migrations can themselves destroy data and require separately
reviewed compatibility and owner approval; their existence is not proof that
reversal is safe.

Choose forward recovery, compatible application rollback or operator-owned
restore/reconciliation from the reviewed recovery plan. Do not automatically
choose restore after a rollout failure. For restore-dependent recovery, require
the responsible operator's backup identity/freshness, relevant restore
rehearsal evidence, accepted recovery objectives, write/quiescence decision,
cross-store/external-effect reconciliation and post-recovery checks.
Do not claim restoring objects recovers deleted data or that backup existence
proves restorability. CD records these gates; it does not operate a backup/DR
programme or execute restore.

## Authoritative references and applicability

Public documentation reviewed 2026-12-29; these links describe tool behavior,
not a verified target installation. This module's maintainers refresh them on
tool, edition, engine/driver or documented behavior changes. The consuming
data/release owners confirm actual applicability and dated target evidence.

- Flyway: [transaction handling](https://documentation.red-gate.com/flyway/flyway-concepts/migrations/migration-transaction-handling)
  and [concurrency/failure FAQ](https://documentation.red-gate.com/flyway/reference/usage/frequently-asked-questions).
- Liquibase: [lock table](https://docs.liquibase.com/secure/user-guide-5-1/what-is-the-database-changelog-lock-table),
  [transaction setting](https://docs.liquibase.com/secure/reference-guide-5-1/changelog-attributes/runintransaction)
  and [rollback limitations](https://docs.liquibase.com/secure/reference-guide-5-1/init-update-and-rollback-commands/rollback).
  These references resolved to Secure 5.1; do not infer feature availability
  in another edition/version.
- Doctrine Migrations 3.10: [implicit commits](https://www.doctrine-project.org/projects/doctrine-migrations/en/3.10/explanation/implicit-commits.html)
  and [migration management](https://www.doctrine-project.org/projects/doctrine-migrations/en/3.10/reference/managing-migrations.html).
- Laravel 13: [migration isolation and execution](https://laravel.com/php/docs/13.x/migrations).
  Reference versions are not upgrade recommendations; use installed-version
  documentation when applying this guidance.
