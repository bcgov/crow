# Azure Pipelines CI

Use when the [CI router](../SKILL.md) selects Azure. Apply the
[shared gate](foundation.md) and the routed Java, .NET, or PHP CI module.

1. Confirm Azure DevOps Services vs. Server version, source provider,
   available agent pool/OS/tools, approved service connections, and
   organization policies. Inspect classic builds through the Build service
   and classic releases through the Release service; the Pipelines listing
   does not provide the classic task graph. If definition detail is missing,
   request a sanitized export or authorized read-only API access instead
   of inferring steps from names.
2. For new work write only repository-owned Azure pipeline YAML. Match task
   versions and features to the **actual** server and installed extensions;
   do not assume Services-only hosted agents, caching, environments, or
   pull-request features exist on an older Server. Use reviewed templates
   when existing policy requires them. Restrict job authorization scope,
   repository permissions, and service connections to the required project
   and tasks.
3. Configure triggers appropriate to the source provider; GitHub PR and
   Azure Repos branch policies have different validation controls. For
   GitHub-sourced builds, confirm the GitHub connection's read scope and
   validate the source revision against the shared fork/agent trust rules.
   Review provider-level fork build settings: disable automatic fork runs
   on internal agents or use an isolated agent with no internal access.
   For YAML CI, inspect the definition in the pushed branch, path filters
   and UI overrides. Repository-resource triggers support Azure Repos Git
   only and do not support batching; verify target Server support.
4. For Java choose the existing wrapper and verified JDK; for .NET choose
   the verified SDK and solution/project; for PHP choose the verified PHP
   runtime/extensions and Composer with the project's lockfile policy. Restore, lint, build, run every
   discovered unit, integration, and UI test suite, publish actual reports,
   and enforce audit/coverage/quality gates before artifact publication.
   Package database changes under the common artifact rule, not as an
   implicit deployment. Add SonarQube Prepare/Analyze/Publish only when the installed
   extension supports the selected version. The Publish task's
   `pollingTimeoutSec` only bounds polling and reports the gate; it does
   not make a red gate fail the build. When the gate must block CI, set
   `sonar.qualitygate.wait=true` and a bounded timeout in the Prepare task's
   `extraProperties`, or use a verified blocking check. Verify that a red
   or missing result fails the job. Do not embed host URLs or credentials
   in YAML. Offer inline scanning only when straightforward; otherwise
   recommend a separate nightly build with a confirmed schedule. Do not make
   it a dependency or gate for the parallel build or promotion unless required
   by the owner or an existing policy; ask whether blocking is required.
   Associate the scan and reports with the exact revision; a nightly scan may
   lag and cannot gate a different revision.
   If required enforcement cannot be verified, keep it open rather than
   silently downgrading the gate. Obtain owner approval for changes to an
   existing scanner's schedule or blocking policy.
5. For classic migration, document the original steps, task inputs,
   schedules, variables, artifacts, environments, approvals, and consumers.
   For a requested release migration, use
   [CD Azure release authoring](../../crow-continuous-delivery/modules/azure-release-pipelines.md)
   through the explicit CD handoff, not CI-authored deployment YAML. Preserve
   release stages while editing builds; a classic release does not
   export to equivalent YAML automatically. If retaining the release,
   preserve and verify its build source, artifact type, alias, paths, triggers,
   approvals and consumers. Keep the original for rollback until parity is
   verified. Leave unrelated operations/database maintenance outside scope.
   Compare enabled states, conditions, failure policy, variables, build
   configurations, tests and required versus advisory gates. Reject missing,
   unresolved or invalid required variables early without printing secrets.
   Use Build Artifacts when Pipeline Artifacts are unsupported on the target
   Server. Follow the [single-drop artifact pattern](#single-drop-artifact-pattern)
   when it matches the existing contract. Do not assume parallel publication
   to a shared artifact is safe:
   verify collisions, retries, stale or partial outputs, retention and
   cancellation. Partial artifacts are not promotable without explicit owner
   approval and a verified promotion gate.
6. Validate YAML locally, preview/validate it against the target Azure
   version when authorized, then run the relevant build and tests. State
   which trigger, service-connection, gate, and migration behaviors remain
   unverified without a provider-side run. For a classic migration, request
   one bounded read-only independent challenge of the observed definition
   and proposed YAML when a reviewer is available; otherwise check the
   mapping yourself and disclose that no independent review ran. Seek
   omitted triggers, tasks, artifacts, checks, or broader service-connection,
   secret, job, fork, and runner privileges. Verify objections against source,
   correct any unmapped approval or broader privilege with owner review, and
   retain the original for rollback. Reviewer agreement does not establish
   provider-side parity or authorize cutover.
   When sanitized exports are available, mechanically compare fields such as
   triggers, task names/versions/inputs, schedules, variable declarations,
   artifact paths, and environment/check declarations. Treat the comparison
   as a mapping aid, not proof of equivalence: service-connection permissions,
   secret access, fork isolation, provider-side checks, and actual execution
   still require separate source, owner, or provider verification.
7. For self-hosted Windows agents, consider the guarded
   [cleanup template](../templates/azure-cleanup-workspace.yml) unless the
   user opts out. Leave it disabled or omit it from operational jobs until
   validation on the target or a representative agent confirms compatibility
   with all later post-job handlers and credential cleanup. It frees workspace
   disk space using PowerShell rather than a separate cleanup extension. Prefer
   PowerShell 7 for Windows agents
   when its installation and maintenance are verified; set the template's
   `usePowerShell7` parameter to `true`. Otherwise it defaults to Windows
   PowerShell 5.1 for compatibility; disclose the fallback and confirm it is
   available and supported on the target. Windows PowerShell 5.1 is deprecated
   but remains supported under the applicable Windows lifecycle; plan a move
   to maintained PowerShell when the agent is ready. Test both supported
   runtimes and do not assume PowerShell 7 is installed. For a verified
   PowerShell 7 agent, reference the copied template with:

   ```yaml
   - template: templates/azure-cleanup-workspace.yml
     parameters:
       usePowerShell7: true
   ```

   Replacing an extension can avoid that extension's outdated Node.js warnings, but
   `PowerShell@2` itself may use a Node.js task handler; it does not eliminate
   Node.js dependencies or warnings from the agent or other tasks. Verify the
   installed task and agent on the target Server.
   `PowerShell@2` selects task major version 2; a future major version 3 is
   not selected automatically. Updates within the selected major may change
   with the installed task/Server. With `usePowerShell7: true`, the task uses
   `pwsh.exe` on the agent's PATH; installing a newer version does not update
   the pipeline or guarantee which executable PATH selects. Recheck task
   compatibility, runtime support, PATH and cleanup tests after upgrades;
   do not switch task majors or runtimes without target verification.
   The local fixtures exercise the script in each shell and simulate Git
   credential removal; they do not execute Azure checkout or its post-job
   handler. Only with explicit authorization, validate on a disposable,
   nonproduction workspace on the target agent or a representative agent
   with the same OS, agent, task, runtime, checkout and post-job configuration.
   Confirm runtime selection, checkout credential cleanup without exposing
   tokens, all later post-job inputs and outputs, cache saves where applicable,
   cancellation, warnings and job results. Do not treat skipped or failed
   checks as a pass. Record the tested configuration and limitations; repeat
   relevant checks after changes to the agent, tasks or checkout configuration.
   If authorization or validation is unavailable, report the template as
   unverified and leave it disabled in operational jobs.
   Copy it into the target repository or configure an authorized template
   repository: Azure resolves templates at compile time. Add a reference as
   the last normal step of each eligible job, after test and artifact
   publication; a steps template does not run in jobs that omit it. Inventory
   all later post-job handlers and their required files first. For example,
   `Cache@2` saves caches in a post-job handler; its cached directory and
   file-based key inputs must survive cleanup. This template deletes workspace
   contents other than `.git` and skipped reparse points, so omit it when
   required inputs may be deleted or cannot be determined. Do not rely on
   `always()` or normal-step ordering to run after post-job handlers. An
   alternative cleanup mechanism must have verified ordering and scope on the
   target provider before use.
   It removes workspace contents, including hidden files, but preserves `.git`
   and skips reparse points. It does not clean other workspaces, agent temp,
   caches outside the workspace or server artifacts, and is not secure erasure.
   Invalid paths, unsupported layouts or ordinary removal failures produce
   warnings and may leave files behind.
   `workspace.clean` is pre-job, not post-job; a final `always()` step still
   runs before agent post-job handlers and cannot guarantee cleanup after agent
   loss or cancellation timeout. The template preserves Git metadata for
   checkout post-job cleanup; if that handler never runs, persisted
   credentials may remain on disk. Verify extension compatibility before
   replacing one, and prefer an approved trusted CA to disabling TLS
   verification. Never assume warning-only task output preserves a
   particular Azure job result without a provider-side run.

## Single-drop artifact pattern

Classic builds commonly publish one Build Artifact named `drop` with a
separate folder for each project or component, for example:

```text
drop/                 (one published artifact)
  ProjectA/           (ProjectA outputs)
  ProjectB/           (ProjectB outputs)
```

For a new Azure build, when parallelization is requested and no existing
consumer contract or user requirement specifies another layout, use this
single `drop` with project or component subfolders as the default. Disclose
the assumption and accept a different requested layout; do not assume every
new build needs this structure when parallelization is not requested.

Inspect the classic definition and downstream consumers to confirm the
artifact name, project folder names, nested paths and required files. When
this is the existing contract, preserve that one `drop` and its exact
relative layout by default, including outputs other than project builds.
Do not replace it with one final artifact per project, add an extra `drop`
directory, or flatten folders. The release's source alias is separate from
the artifact's internal layout. If evidence is missing, treat this pattern as
provisional and request the artifact listing and release paths; do not
silently change a different observed contract.

Parallel jobs have separate workspaces. A safe candidate is for each job to
publish uniquely named intermediate artifacts, then for a dependent
aggregation job to download outputs from the same run, assemble the original
folder structure directly under a staging root, and publish that root as one
final artifact named `drop`. Preserve the existing artifact type when
migrating; for new builds choose a type supported by the target and consumers.
Ensure any classic release selects only the final artifact. Explicitly
require every producer to succeed; skipped jobs or
failed jobs allowed to continue must not silently satisfy the gate. Validate
expected folders and required files, detect collisions and unexpected paths,
and select current-run outputs from the intended successful attempts. Avoid
intermediate-name collisions on retries. Do not assume concurrent writes to
the same artifact are safe. For migrations, compare a successful classic drop
and YAML drop by relative paths and required contents, then verify the release
consumes the result on the target Server when authorized. Until then, artifact
and release parity remain unverified.

See [Azure Pipelines security](https://learn.microsoft.com/azure/devops/pipelines/security/overview),
[YAML templates](https://learn.microsoft.com/azure/devops/pipelines/process/templates),
[pipeline caching](https://learn.microsoft.com/azure/devops/pipelines/release/caching),
[repository resources](https://learn.microsoft.com/azure/devops/pipelines/yaml-schema/resources-repositories-repository),
[Pipeline Artifact task support](https://learn.microsoft.com/azure/devops/pipelines/tasks/reference/publish-pipeline-artifact-v1),
and [classic-to-YAML migration](https://learn.microsoft.com/azure/devops/pipelines/release/from-classic-pipelines).
