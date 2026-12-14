# Azure YAML deployment and classic release migration

Load with [Azure CI guidance](azure-pipelines.md) only when authoring an Azure
deployment pipeline or migrating a classic release. User approval to write
repository YAML is not approval to configure Azure, trigger a run, deploy,
change a database or cut over.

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
5. Validate syntax locally and, only with explicit authorization, validate
   against the target provider and exercise a nonproduction deployment.
   Compare the same artifact/revision, stage ordering, conditions, approvals
   including rejection and timeout, permissions, secret references, failures
   and rollback. Record untested provider controls and unsupported behavior
   as open items; never claim parity or authorize production cutover from YAML
   inspection or reviewer agreement alone. Production runs and provider
   changes require separate explicit authorization for the named target.

See Microsoft Learn: [deployment jobs](https://learn.microsoft.com/azure/devops/pipelines/process/deployment-jobs),
[approvals and checks](https://learn.microsoft.com/azure/devops/pipelines/process/approvals),
[classic gates and approvals](https://learn.microsoft.com/azure/devops/pipelines/release/approvals/),
and [scheduled triggers](https://learn.microsoft.com/azure/devops/pipelines/process/scheduled-triggers).
