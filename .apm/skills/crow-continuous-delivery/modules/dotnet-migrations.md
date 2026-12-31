# .NET migration release requirements

Use for EF Core or EF6 migration deployment requirements with the
[delivery foundation](foundation.md) and
[shared database release contract](database-releases.md). CD authors only:
confirmation never permits database/provider execution or invoking migration
tools to generate, validate or apply changes. A release record is not approval.

Schema design, provider-specific modeling and the configured migration ledger
remain owned by [Data Architecture's EF guidance](../../crow-data-architecture/modules/orm/entity-framework.md).
Do not select a database engine, invent a second ledger, repair history or port
EF6 migrations to EF Core as a deployment convenience.

## Discover the actual migration path

Record owner-confirmed EF family/version, provider/engine versions, runtime
family, execution OS/architecture, context/migrations configuration, source
revision, artifact identity and migration range. Label facts `Verified`,
`Inferred` or `Unknown`. EF6 can run on modern .NET; its name does not prove
.NET Framework hosting. EF6 and EF Core migration artifacts are incompatible.

Tool setup is not migration generation; generation instructions are not proof
of a successful run or published contents. Published SQL/bundles are not proof
of database application. Require the foundation's evidence binding at each
stage; missing evidence is `Unknown`, not database change **no**.

| Evidenced option | Required distinction |
| --- | --- |
| EF Core reviewed SQL | Use a reviewed, bounded script with an engine-compatible runner. Confirm provider support before requesting idempotent output; history checks do not establish atomicity or recoverability. |
| EF Core bundle, where supported | Pin the build inputs, target OS/RID and dependencies. Execution does not need the SDK, EF tools or source; framework-dependent bundles still need a compatible runtime, and self-contained bundles retain native prerequisites. |
| EF6 Code First SQL | Use EF6's reviewed script output and explicit source/target migrations. Confirm the configured history/context identity and provider behavior rather than borrowing EF Core flags. |
| EF6 executable tooling, where required | Verify the exact package-matched executor, loader/runtime, architecture, assemblies, configuration and provider dependencies. Current docs use `ef6.exe` instead of legacy `migrate.exe`; do not assume option equivalence across versions. |

Mandatory generated-SQL review requires the reviewed-script path: current EF
Core bundles cannot expose their SQL or list contained migrations for review.
A companion script does not prove complete bundle execution equivalence.
Inventory custom SQL, callbacks, configuration-dependent behavior and seeding
for the selected path. EF Core scripts do not invoke `UseSeeding` delegates;
bundles can, and synchronous/asynchronous paths can invoke different delegates.
Review and pin all schema/data effects, not only generated DDL.

## Authoring for a separately authorized execution owner

- Reuse [CI packaging](../../crow-ci-pipelines/modules/foundation.md): require
  reviewed application/migration artifacts from the approved source/build,
  pinned EF/tool/provider dependencies, manifest/digest and trusted provenance.
  Do not regenerate or modify a promoted script/bundle for an environment.
- Confirm intended database/context, actual configured ledger, allowed starting
  state, explicit target migration and expected postconditions. Do not accept
  implicit latest, an unexplained baseline or a fallback connection target.
  Explicitly select the generation/execution environment and required
  nonsecret configuration; tooling can construct a context and execute
  application code, so it is not an offline static validation shortcut.
- Require a separate least-privileged migrator identity with only approved
  schema/data-change permissions. Ordinary application credentials cannot
  administer the schema or be elevated to simplify release execution.
  Protect credential delivery and logs; no connection secrets in source,
  artifacts, command transcripts or release records.
- Apply the [foundation startup-writer check](foundation.md#database-change-and-startup-writers), including EF6
  initializers and effective automatic-migration configuration. An explicitly
  isolated disposable development/test exception is outside this pathway,
  not a replica-entrypoint shortcut.
- Require one migration coordinator per affected database. EF Core 9+ runtime
  migration APIs, tools and bundles use provider-specific migration locking;
  generated SQL scripts do not receive that protection. Do not assume EF6 or
  earlier EF Core has equivalent locking, or that a pipeline lock coordinates
  other writers. Check seeding and application/schema overlap as well.
- Establish the exact engine/provider/tool transaction, batch, DDL, timeout
  and fail-on-error behavior, including nontransactional operations. Do not
  promise universal atomicity, wrap migrators in an unsupported outer
  transaction, or equate idempotent history checks with safe retry.

CD may implement these requirements as a gated release job/step invoking the
reviewed artifact. Data Architecture retains migration sources and CI builds
the artifact; CD neither regenerates it nor executes the authored runner.
Use the actual matching EF family/tool contract, not invented common flags.

## Compatibility, failure and nonactivation

Use the [shared database contract](database-releases.md) for compatibility,
expansion/backfill/contraction sequencing, destructive approval and
recoverability rather than maintaining a second procedure. Missing
compatibility, approval or recovery prerequisites block dependent authoring;
never emit an executable bypass.

Specify that failure, timeout, cancellation or unexpected schema/history state
halts dependent promotion/readmission pending owner assessment of actual
effects. No blind retry, automatic unlock, ledger repair or downmigration.
Prior application binaries do not reverse schema/data changes; recovery must
be compatible with retained data, seeding and external effects. Use the
[canonical continuity/runbook requirements](../../crow-high-availability/modules/deployment-and-recovery.md)
where needed; an HA report is evidence, not consumer JSON or execution approval.

Apply the foundation's [write-effect gate](foundation.md#evaluate-the-effect-of-every-write)
and [provider ownership boundary](foundation.md#promotion-and-control-ownership).
Migration-tool generation and previews are not offline validation shortcuts.

## Authoring acceptance

Review that unsupported family/provider/tool combinations and unknown
context/range block dependent output; scripts and bundles do not silently
share seeding/locking assumptions; startup migration and ordinary application
schema administration are rejected; and destructive or interrupted changes
cannot bypass compatibility, explicit approval or recovery prerequisites.

## Public sources

Reviewed 2026-12-29: `Verified` documentation behavior, not target execution.
Recheck exact EF/provider/tool/runtime versions when inputs change. Microsoft's
startup-migration examples do not override the shared-environment prohibition.

- [EF Core scripts, bundles, environments, seeding and locking](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/applying)
- [EF6 Code First migration and script options](https://learn.microsoft.com/en-us/ef/ef6/modeling/code-first/migrations/)
- [Current EF6 executable tooling](https://learn.microsoft.com/en-us/ef/ef6/modeling/code-first/migrations/ef6-exe)
- [EF6/EF Core runtime and migration compatibility](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/porting/)
