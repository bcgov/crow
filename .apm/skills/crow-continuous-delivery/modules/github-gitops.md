# GitHub release authoring and OpenShift GitOps

CD authors release/deployment workflows; CI produces the immutable artifacts.
Apply the [foundation](foundation.md), including output approval and the
write-effect gate. A workflow containing future deployment commands is an
authoring output, never authority to run those commands now.

## Select the mechanism and files

Use the [original OpenShift resource family](../resources/openshift/README.md)
as a tested starting point, not copied environment configuration. Adapt only
the modules justified by the workload: the chart is a dependency-free,
stateless HTTP workload, not a universal Java/PHP/.NET application topology.
Workers, persistent state and special networking require actual design inputs.
No bundled database, platform bootstrap, SCC grant or assumed tier settings.

The shipped GitHub profile uses **one repository** for the selected CI run,
its release-manifest artifact and GitOps values. Copy the chart, adopted
environment values and documented scripts into the confirmed `delivery/`
layout. CD drafts workflows only at a confirmed nonactivating destination;
separately authorized operators install or activate `.github/workflows/`.
Inactive environment placeholders
must not be copied as adopted values. The controller watches only the
reviewed chart/configuration revision, never promotion branches or migration
drafts. Verify that branch/path selection with the operator.

For combined CI/CD workflows, keep the same build/release ownership and
single serial root-file writer as [Azure authoring](azure-release-pipelines.md).
CI changes must preserve release stages; CD changes must not rebuild the image
or weaken CI gates.

## Original resource contract

- The chart consumes `image.repository` and lowercase SHA-256 `image.digest`
  as `repository@digest`, with no tag fallback. Its values schema and render
  tests reject missing/malformed identity. A digest is not registry access,
  publisher authentication, architecture compatibility or an admission result.
- Keep each adopted environment's reviewed configuration in its values JSON:
  route host, replicas, resources and secret references may differ by target.
  Shared chart defaults remain reusable; image-only files can use them.
  Promotion changes only the image digest and preserves other configuration.
  The offline verification must render every adopted environment's merged
  values, not just its image.
- Materialize the helper, chart values schema and selected environment from
  the trusted workflow commit, never a dispatch-selected revision. The helper
  validates supplied overrides against that schema; mandatory Helm checks
  validate the complete merge with defaults, not a second schema catalogue.
- Confirm probes, ports, resource requests/limits and image arbitrary-UID
  compatibility. The baseline drops capabilities, prevents privilege
  escalation, disables ServiceAccount token automount and sets no fixed UID,
  GID or `fsGroup`. Do not grant `anyuid` or add privileged permission fixers.
  Read-only filesystems need actual image/writable-path evidence.
- The Argo Application is separate from the workload chart. Keep explicit
  project, source path, reviewed revision, destination and ordered value-file
  selection. Omit automated sync, prune, self-heal, cascading finalizers,
  namespace creation and hooks from the starter. Their omission does not
  establish that a parent controller cannot activate a write.
- Trace shared render inputs, effective values precedence and every consumer
  under [OpenShift guidance](openshift.md). Version-specific rendering,
  extension schemas and resource admission remain separate checks.

## Secret-free pull-request verification

Use `pull_request` on an isolated hosted runner, `contents: read`, no
deployment identity, OIDC, secret injection or privileged trigger. Pin actions
and tools to verified identities; do not persist checkout credentials.
Set a timeout and propagate every failed/missing result.

Acquire approved tools separately, then lint/render only known local inputs:
no dependencies, plugins, post-renderers, DNS, `lookup`, server dry-runs,
remote schemas or code-executing generators. The supplied tests validate chart
contracts and render **all adopted environment files**. No adopted environment,
invalid placeholders or a missing Helm binary fails explicitly. Do not mask
missing environment readiness by skipping its file after adoption.

Helm lint/schema/render checks are not complete Kubernetes/Argo/OpenShift
schema validation, admission or business tests. Add trusted local versioned
schemas where the consuming repository already provides them; report absent
coverage. Never call a cluster to make a local check appear complete.

## Same-repository promotion profile

The [promotion workflow](../resources/openshift/workflows/promote-cd.yml.template)
is manually dispatched from the trusted protected default branch. Before
adoption, verify the repository plan supports the required environment
protection, reviewer/branch rules and token permissions, and that they are
configured. A named environment alone is not protection; missing controls
block activation, not justify running unprotected.

1. Select the fixed environment, exact CI run and requested digest. The
   expected CI workflow ID, trusted branch and manifest contract are reviewed
   configuration, not dispatch-controlled inputs.
2. Verify a successful same-repository CI run from the approved workflow,
   trusted branch/event and source revision. Consume the exact named,
   nonexpired bounded `release-manifest` artifact from that run. Require the
   [CI-produced manifest](../../crow-ci-pipelines/modules/github-actions.md#gitops-promotion-manifest)
   and compare its run/source/image identity, not an operator-created substitute.
   Missing producer work is an explicit CI handoff prerequisite.
3. Use the fixed environment-to-file mapping to update only the image digest.
   Do not rebuild, change image repository, select `latest`, expand an
   arbitrary input path or alter another environment. Tests cover mismatches.
4. Push a **new, non-watched promotion branch**; never force-push or update an
   existing branch. Only the API/artifact read and push steps receive the
   job-scoped token. The shipped profile needs `actions: read` and
   `contents: write`, not PR-write or cross-repository access.
5. A human opens its PR. Require the actual verification result for that PR
   revision before merge; a token-created push does not prove checks ran.
   Record promotion evidence from the prior environment, required approvals
   and any [migration postconditions](database-releases.md#openshift-migration-job-placement)
   as pre-merge gates. Desired-state equality alone is not proof of successful
   prior rollout. No automatic PR merge, controller sync or database execution.

GitHub event behavior changes: current documentation describes
approval-required runs for certain token-created PR events and suppresses
ordinary token-created push runs. Do not assume either all events run or no
PR events run. This profile deliberately uses a human-created PR; verify the
actual required checks and rules before merging. Cross-repository GitOps,
automatic-PR and automatic-merge variants are outside the shipped profile.
Only separately requested nonactivating drafts with explicit open design,
identity, event/control and activation gates are eligible; never infer a
ready variant or an implicit broader token.

## Other evidenced release jobs

CD can author separately requested protected release jobs for supported
targets, including [Windows .NET](windows-dotnet.md), or jobs invoking
[reviewed migration artifacts](database-releases.md). Establish the actual
runner trust boundary, process model, tools, target, artifact download and
identity before writing their commands. Keep privileged jobs separate from
untrusted PR verification, require approved environments and bounded failure
handling, and do not assume hosted runners reach private targets.
The shipped GitOps workflow is not a direct-deployment or migration runner;
do not insert cluster/database credentials into it to change that role.

## Sources and upkeep

`last_confirmed: 2026-12-30`; `review_after: 2027-01-30`, or earlier on
source/tool/controller changes. Crow maintainers own resource tests and pins;
consuming owners confirm target versions and controls at use.

The reviewed acquisition pin is Helm 4.3.3. Offline checks also accept stable
Helm 4.x at or above 4.3.3, including compatible workstation updates, while
retaining every actual schema/render assertion. Crow maintainers recheck the
latest stable release and upstream maintenance on stable-minor/security changes
and before adoption; compatibility acceptance is not a perpetual support claim.
Do not silently install or downgrade tools in tests. Verify the target
controller's actual renderer and compatibility separately; local success does
not establish them or justify an unmaintained fallback. OKD 4.20 sources
describe upstream behavior, not a confirmed B.C. tier/SCC configuration.

- [Helm charts and values schemas](https://helm.sh/docs/topics/charts/)
  and [local template limits](https://helm.sh/docs/helm/helm_template/);
  [maintenance policy](https://helm.sh/docs/topics/version_skew/).
- [Argo Helm inputs](https://argo-cd.readthedocs.io/en/stable/user-guide/helm/),
  [Application specification](https://argo-cd.readthedocs.io/en/stable/user-guide/application-specification/)
  and [automated sync](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/).
- [OKD security context constraints](https://docs.okd.io/4.20/authentication/managing-security-context-constraints.html)
  and [arbitrary-UID image support](https://docs.okd.io/4.20/openshift_images/create-images.html).
- [GitHub secure use](https://docs.github.com/en/actions/reference/security/secure-use),
  [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax),
  [workflow triggering](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)
  and [deployment environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).
