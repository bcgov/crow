# Azure YAML deployment and classic release migration

Load with [Azure CI guidance](../../crow-ci-pipelines/modules/azure-pipelines.md)
only when authoring an Azure deployment pipeline or migrating a classic
release. CI owns building and publishing artifacts; CD owns release/deployment
definitions, including jobs invoking already-reviewed migration artifacts.
Data Architecture owns migration sources and design. This capability remains
permanently authoring-only: an authored script or job grants no execution
permission. User approval to write repository YAML is not approval to configure
Azure, trigger a run, deploy, change a database or cut over.

## Composition and starter

- Default to repository-owned release YAML; classic definitions remain
  assessment/migration inputs, not live modification targets. Claim neither
  an equivalent classic exporter nor an unverified creation API.
- Combined pipelines require one selected serial root-file integration owner.
  CI owns build stages/templates; CD owns release stages/templates. Preserve
  peer content; no parallel shared-file writers; conflicts stop integration.
  Check CI build → CD release → CI rebuild-only edit preservation.
- Route [CD foundation](foundation.md),
  [CI artifact/trust rules](../../crow-ci-pipelines/modules/foundation.md),
  [database migration gates](dotnet-migrations.md) and
  [Windows guidance](windows-dotnet.md) as relevant; do not duplicate them
  or invent IIS, services, a database engine or executable DDL.
- The [release-only starter](../templates/azure-release.yml.template) is an
  inert resource, not platform validation. Final authoring fills placeholders
  and the fixed `migrationSteps`, `deploymentSteps`, `verificationSteps` blocks
  in reviewed source; their starter steps fail. Do not expose executable
  steps as queue-time `stepList`/object parameters or remove required blocks.
  Author each locked pool/environment and expected producer project/definition
  default together with its single-entry `values` constraint, using literals,
  not variable/expression indirection. Queue inputs cannot redirect those
  bindings; the unprivileged review pool must also be resolved. Verify actual
  Services/Server version, tasks/extensions, runtimes and feature support.
  It supplies no CI, PR, pipeline-resource or scheduled triggers; separately
  inspect UI overrides, branch policies and external queueing controls.
- Review the successful producer project/definition/run, trusted revision,
  exact artifact type/name/layout and integrity evidence. No latest,
  triggering-run fallback or rebuild. The starter explicitly downloads Build
  Artifacts with `DownloadBuildArtifacts@0`; verify the installed task and
  use Build Artifacts for matching Server targets. For a supported Services
  Pipeline Artifact producer, replace both downloads with verified
  `DownloadPipelineArtifact@2` specific-definition/run/artifact inputs.
  Download success alone proves neither producer association nor CI quality.
  Verify complete contents and path parity in isolated run/attempt locations;
  never consume stale workspace files.
- Treat per-release `producerRun`, `artifactName`, `schemaChange`,
  `schemaEvidence` and authoring acknowledgement as untrusted claims. Before
  approving each protected stage, resource owners must independently verify
  them against the actual successful expected producer definition,
  trusted branch/revision, artifact integrity and reviewed schema
  classification. Neither a name, download success nor an authoring boolean
  enforces provider checks; configure verified owner controls outside YAML
  and block activation when those controls cannot be established.
- Classify that artifact's schema change as `yes`/`no`/`unknown`; unknown fails,
  and only evidenced `no` bypasses migration. For `yes`, use a separate
  protected migration stage/environment/job and least-privilege identity,
  distinct from deployment; names/pools alone do not establish separation.
  Supplied migration steps enforce shared approval, coordination, baseline
  and recovery gates, consume reviewed immutable sources, and verify
  ledger/schema/data postconditions before success. Deployment requires exact
  migration success or evidenced no-schema. Failed rollout/health verification
  stops promotion; no automatic retry/downmigration/restore or always-deploy.
- Retain Azure CI's bounded read-only independent challenge and mechanical
  sanitized-field comparison; self-check and disclose if no reviewer is
  available. Neither establishes provider parity or permits cutover.

Deployment, checks, schedule and artifact-task sources
([Build Artifacts](https://learn.microsoft.com/azure/devops/pipelines/tasks/reference/download-build-artifacts-v0),
[Pipeline Artifacts](https://learn.microsoft.com/azure/devops/pipelines/tasks/reference/download-pipeline-artifact-v2))
were accessed **2026-12-30**; `review_after: 2027-03-30`, or earlier on source
or target-version changes. Select the actual target version at use; current
public documentation is not evidence that a target supports a control.

## Preserved release and migration contract

1. Establish whether the user wants a combined build/deployment pipeline or
   a separate YAML release pipeline, the target Azure DevOps Services/Server
   version, and a safe validation environment. For a classic migration,
   inspect the supplied release definition and, when authorized, read-only
   provider evidence. Inventory artifact sources and aliases, versions,
   trigger and branch filters, schedules/time zones, stage ordering and
   conditions, environment-specific variables and secrets, task inputs,
   target machines/pools/tags, service connections, approvals, checks,
   gates, retries, deployment history, failure handling and rollback.
   Request missing evidence; do not invent commands, credentials or controls.
2. Map each observed release step to supported YAML jobs, tasks, artifact
   downloads and environment resources on the target version. Choose
   deployment jobs only where supported and appropriate; their checkout and
   automatic artifact-download behavior differs from ordinary jobs. Preserve
   artifact source, version, name and relative layout, including one artifact
   with separate component folders when that is the existing contract.
   For Server, verify the supported Build Artifact download mechanism rather
   than assuming Pipeline Artifacts exist. Preserve existing database
   deployment steps only when explicitly in scope; do not execute them while
   authoring or invent destructive maintenance.
3. Map each approval and check to an actual supported target control with the
   resource owner. Azure resource approvals and checks are configured outside
   YAML; listing an `environment` does not create or verify its approvals or
   checks.
   Do not substitute an inline manual validation task for an existing
   resource-owner check without explicit owner approval and verified
   equivalence. Document required environments, checks, identities,
   permissions, variable groups and service connections for separately
   authorized configuration. Do not rely on an automatically created,
   unprotected environment. If a required control has no verified equivalent,
   mark the migration blocked and do not produce a deployable bypass.

   | Classic behavior | YAML candidate and verification |
   | --- | --- |
   | Scheduled release | Use supported `schedules` and branch filters; YAML cron uses UTC. Check time zone, daylight-saving behavior, UI overrides and target Server support. Map change-only and overlap behavior explicitly: `always` defaults to false and interacts with `batch` (where supported). Confirm each branch's own YAML includes its schedule; disabled pipelines do not refresh schedules. |
   | Pre-deployment approval or gate | A stage may consume a protected resource with separately configured approvals/checks. Confirm owner, identity, timeout, rejection and ordering. |
   | Post-deployment approval or gate | Assess a subsequent protected stage or another owner-approved control. Resource checks run before a stage, not after its deployment; verify timing and failure semantics. |
   | Manual intervention | Assess a supported agentless manual-validation task; do not treat it as equivalent to a resource-owner approval without verification. |
   | Deployment phases and strategy | Map supported deployment jobs, `runOnce`, rolling or canary hooks only where target version and resource type permit; verify retries and rollback against the original. |

4. Author repository-owned YAML using verified tasks, explicit triggers,
   stages, dependencies and failure behavior. Avoid unintended automatic
   deployments; resolve unknown trigger behavior with the owner rather than
   relying on defaults. Keep the original classic release and rollback route
   until owners approve cutover. Flag unsupported task groups, deployment
   groups, gates, locks, manual interventions or other gaps instead of
   silently omitting them. For a new deployment pipeline, obtain the same
   target, artifact, control and rollback requirements from the owner.
5. CD performs local static syntax/contract checks only. Assign target-provider
   validation and any nonproduction deployment to a separately authorized
   operator; CD does not perform them, even when execution approval is supplied.
   Ask the operator for execution evidence comparing the same artifact/revision,
   stage ordering, conditions, approvals including rejection and timeout,
   permissions, secret references, failures and rollback. CD reviews that
   supplied evidence and records untested provider controls and unsupported
   behavior as open items; never claim parity or authorize production cutover
   from YAML inspection or reviewer agreement alone. Production runs and
   provider changes likewise remain separately authorized operator actions
   for the named target.

See Microsoft Learn: [deployment jobs](https://learn.microsoft.com/azure/devops/pipelines/process/deployment-jobs),
[approvals and checks](https://learn.microsoft.com/azure/devops/pipelines/process/approvals),
[classic gates and approvals](https://learn.microsoft.com/azure/devops/pipelines/release/approvals/),
and [scheduled triggers](https://learn.microsoft.com/azure/devops/pipelines/process/scheduled-triggers).
