# Original bounded OpenShift resources

Synthetic, dependency-free **authoring resources**, not an installation or an
approved deployment. No private or third-party source is included. Defaults
deliberately fail image validation. Follow the
[OpenShift gates](../../modules/openshift.md),
[target prerequisites](../../modules/openshift-prerequisites.md) and
[database gates](../../modules/database-releases.md); unknowns remain blockers.

## Adopt only after review

First confirm a nonactivating destination and every watcher. Copying into a
watched source or enabling a workflow is a separate operator-approved change.
Do not copy this whole resource directory into an Argo source.

| Source in this skill | Consumer destination |
| --- | --- |
| `resources/openshift/chart/` | `delivery/chart/` |
| Only selected, reviewed `resources/openshift/environments/<name>.json` | `delivery/environments/<name>.json` |
| `scripts/update-gitops-image.mjs` and `scripts/update-gitops-image.test.mjs` | `delivery/scripts/` |
| `scripts/Test-CrowOpenShiftResources.Tests.ps1` | `delivery/scripts/` |
| `scripts/CrowHelmVersion.ps1` and `scripts/Test-CrowHelmVersion.Tests.ps1` | `delivery/scripts/` |
| Coordinator-owned `scripts/Install-CrowHelm.ps1` | `delivery/scripts/` |
| Selected `workflows/*.yml.template` | Draft first; `.github/workflows/verify-cd.yml` / `promote-cd.yml` only with activation approval |
| `gitops/application.yaml.template` | A separately reviewed controller-definition location, **outside** `delivery/chart` |
| `migrations/job.yaml.template` | A confirmed separately controlled migration location, outside **every** application sync unit |

Use only `development.json`, `test.json`, `production.json`. Copy **only adopted
environments**; remove inactive files rather than leaving placeholder copies in
`delivery/environments`. Replace each adopted image repository and lowercase
`sha256:<64 hex>` digest from reviewed CI output. **One JSON values file per
environment** contains `image` plus its reviewed non-image overrides from
`chart/values.schema.json`: Route host, replicas, resources, probes/ports and
existing secret/pull-secret references. No tags, arbitrary fields/paths or secret
values. Image-only files remain supported; omitted settings use chart defaults.
At least one adopted file is required. Review chart defaults and each adopted
override: HTTP endpoints, probe semantics/timings, CPU/memory/ephemeral-storage,
replicas and secret references. Example resource
quantities and a replica count do not establish capacity or continuity.

Set merged `targetTier` to the confirmed `silver`, `gold` or `emerald` target.
The chart's placeholder deliberately blocks unreviewed adoption; use reviewed
shared chart defaults only when the tier is genuinely common to all consumers.
The distributed environment files contain no real tier or classification
default. Resolve the [pod-classification gate](../../modules/openshift-prerequisites.md#pod-classification-and-metadata):
extra `podLabels` are applied to the Deployment's pod template without changing
selectors. Emerald requires owner-selected `DataClass`; migration pods need
their own separately reviewed label. Labels do not establish network access.
Label values are strings: `null` overrides are rejected, and an empty
`podLabels` map does not clear reviewed shared defaults.

`environments/test.json` and `production.json` are unmistakably synthetic,
distinct examples: `synthetic-test.example.invalid` versus
`synthetic-production.example.invalid`, two versus three replicas, different
resource bounds and synthetic secret references. Their image placeholders
intentionally block adoption until replaced and reviewed. These are not tier
recommendations; do not copy inactive files.

Promotion changes **only the `image.digest` JSON string token**. All other
UTF-8 bytes—including field order, spacing, LF/CRLF, number spelling, escaped
keys/strings and reviewed non-image settings—are preserved. No canonical format
is required. Duplicate decoded keys at any depth (including escaped aliases),
invalid JSON, BOM/invalid UTF-8, unknown settings and placeholders fail closed.
The helper reuses the chart schema to check supplied overrides; it is not a
general JSON Schema engine. Mandatory offline Helm checks validate the complete
merged values, including defaults and required fields, for every adopted file.
Changing reviewed configuration is a separate human-reviewed edit, not a side
effect of promotion.

The application must support an arbitrary nonroot UID, a read-only root
filesystem and only `/tmp` writes. There is no fixed UID/GID/fsGroup, RBAC grant,
database, storage claim or application-startup migration. The dedicated
application ServiceAccount and pod disable token automount. `existingSecret`
and `imagePullSecrets` name preexisting objects; this chart creates no secrets.
Secret references must be lowercase DNS subdomains with valid, nonempty
dot-separated labels. Numeric/boolean-like names remain strings; offline
verification accepts Helm's quoted pull-secret names.
Route is off by default. Enabling it requires an explicitly confirmed hostname
and review of edge TLS/router certificate policy; no target routing is inferred.

The inert Application selects only `delivery/chart`, one environment value
file and a reviewed full commit. It contains no automated sync, prune,
self-heal, cascading finalizer or namespace creation. Keep these defaults
absent. Changing its reviewed revision or manually syncing is a separate
operator action, not an effect of this promotion workflow. Trace effective
Argo value precedence and all other consumers; do not add overriding image
parameters that bypass the reviewed environment file.

## Same-repository GitHub profile

This optional profile targets **GitHub.com**, fixed hosted `ubuntu-24.04` runners,
Node 24, PowerShell and the documented REST API version **2026-03-10**. Reverify
API-version support before activation. It is not a GitHub Enterprise/cross-repository identity
design. CI must already produce, after its required build/test/scan/publication
gates, one artifact named **`release-manifest`** containing exactly the root
file **`release-manifest.json`**:

```json
{
  "schemaVersion": 1,
  "buildRunId": "123456",
  "sourceRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "image": {
    "repository": "registry.example.invalid/synthetic/web",
    "digest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  }
}
```

These are synthetic identities, not usable proof. **CI derives** the actual
run ID, full source SHA, repository and digest from its own successful gated
image build, verifies the published image identity and manifest contents, and
retains the artifact through the promotion/recovery window. Never manufacture
the proof from dispatch inputs. Missing producer support blocks activation and
requires the CI owner; CD does not rebuild or invent an operator manifest.

Consumer limits are intentional: JSON ≤8 KiB, ZIP ≤64 KiB, API JSON ≤1 MiB,
at most 100 run artifacts and exactly one matching name (including expired
matches). ZIP must have one regular root file, stored/deflated, no directories,
encryption, ZIP64 or archive comments. Missing, expired, malformed, oversized,
ambiguous or incomplete data fails without fallback. No archive is extracted
to disk or executed.

Before activation, replace **fixed reviewed configuration** in promotion:
numeric CI workflow ID, trusted CI branch, exact image repository and a protected
promotion environment name. Verify plan availability, required reviewers,
no self-approval/bypass as appropriate, permitted default-branch source,
repository protections and required PR checks. Confirm **`cd-promote/` is
unwatched** by controllers, branch-triggered pipelines, application generators
and other consumers. A name alone is not evidence. Keep the default branch and
workflow/helper changes trusted and review-controlled.

Dispatch accepts only an environment choice, CI run ID, full source SHA and
digest. It verifies successful same-repository CI, exact workflow ID, trusted
branch and `push`/`workflow_dispatch` event, repository IDs, run/source and
manifest image identity. PR/fork code is never checked out in the privileged
job. Only the helper, chart values schema and selected adopted environment are downloaded from the
trusted **workflow commit**, not the supplied CI SHA. The write token is
explicitly available only in the API-download and branch-publication steps;
no credentials persist in Git configuration, files or outputs.

Publication uses Git Data API blob/tree/commit creation followed by one atomic
**create-ref** call. Only the digest token in one fixed environment file changes,
based on the trusted workflow commit; all reviewed settings remain byte-identical.
This publishes a fresh branch without a force push,
fast-forward of an existing branch, TOCTOU overwrite, merge, PR API or
cross-repository scope. A branch collision fails; any unreferenced Git objects
from a failed publication confer no authority to retry/update the ref.

A **human opens the PR**. Required verification must actually run and pass at
the reviewed PR head; do not infer it from token-generated pushes. Confirm any
GitHub approval-required event runs, branch rules and checks in the actual
repository. There is no `pull-requests: write`, OIDC, cluster identity,
deployment, migration invocation or automatic merge in these workflows.

**Human premerge gates:** record the approved order of adopted environments
(for example development → test → production), same-digest predecessor
acceptance and any explicitly approved omissions; compatibility/no-schema
classification; and, where required,
approved migration baseline/drift/coordination, immutable artifact and separate
identity, result **and ledger/schema/data postconditions**, plus accountable
approval. Failed, timed-out, cancelled or unknown migration/health halts
merge/rollout. Desired-state digest, exit code and probes alone prove none of
these. Recovery is reviewed; no automatic retry/downmigration.

## Separate migration draft

Replace every placeholder, including a unique release/artifact/attempt Job
name, reviewed positive `activeDeadlineSeconds`, immutable reviewed image and
entrypoint/arguments, resource bounds, separate preexisting migration
ServiceAccount and secret reference. Data Architecture owns migration source
and compatibility; the operator activates the reviewed definition through its
approved process. Confirm all database gates above before dependent promotion.
Keep `backoffLimit: 0`, `restartPolicy: Never`, token automount off and no
hooks/waves, automatic cleanup or TTL. Capture retained result/postcondition
evidence before any separately approved cleanup. Unknown/partial failure
requires owner reconciliation, never blind rerun or automatic ledger repair.
Replace the entire `activeDeadlineSeconds` value, including its quotes, with
an unquoted positive integer.

## Offline verification, after lint

The [PowerShell suite](../../scripts/Test-CrowOpenShiftResources.Tests.ps1) is
auto-discoverable in Crow. It fails if Helm is missing and installs nothing.
It accepts PATH or `-HelmPath` and uses only this known original chart plus
synthetic fixtures; no plugins, dependencies, post-renderers or live calls.
In an adopted repository it requires the actual environment directory.
For a GitHub-hosted CI runner with `RUNNER_TEMP`:

```powershell
node --check delivery/scripts/update-gitops-image.mjs
node --check delivery/scripts/update-gitops-image.test.mjs
# Separately reviewed acquisition, before offline checks; installer owned by coordinator.
$destination = Join-Path $env:RUNNER_TEMP ('crow-helm-' + [guid]::NewGuid().ToString('N'))
$helmPath = ./delivery/scripts/Install-CrowHelm.ps1 -Destination $destination
./delivery/scripts/Test-CrowHelmVersion.Tests.ps1
node --test delivery/scripts/update-gitops-image.test.mjs
./delivery/scripts/Test-CrowOpenShiftResources.Tests.ps1 -HelmPath $helmPath -EnvironmentDirectory ./delivery/environments
```

On a workstation, use an already installed compatible Helm without acquisition:

```powershell
node --check delivery/scripts/update-gitops-image.mjs
node --check delivery/scripts/update-gitops-image.test.mjs
$helmPath = (Get-Command helm -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
./delivery/scripts/Test-CrowHelmVersion.Tests.ps1
node --test delivery/scripts/update-gitops-image.test.mjs
./delivery/scripts/Test-CrowOpenShiftResources.Tests.ps1 -HelmPath $helmPath -EnvironmentDirectory ./delivery/environments
```

Installer contract: reviewed stable Helm **4.3.3**, mandatory `-Destination` naming a
new directory that the installer creates. It outputs the Helm executable path
and leaves PATH unchanged; pass that returned path through `-HelmPath`.
Workstation checks accept an already installed stable **Helm 4.x >= 4.3.3**,
not only the exact CI pin. Compatible patch/minor updates still run all
assertions; prereleases, malformed versions and unsupported major versions
fail explicitly. Tests never install, downgrade or silently fall back.
No tool acquisition inside tests. PR verification has
only `contents: read`, no secret/write/OIDC access, a fixed hosted isolated
runner and a timeout. It renders every adopted file, rejects placeholders,
unexpected filenames and an empty directory, tests actual changed-digest
consumption, schema failures and key restricted-context/sync-unit invariants.
Node built-in tests use synthetic data and mocked APIs; no network or packages.
The PowerShell suite calls the same dependency-free Node environment checker,
then native Helm validates/renders the schema-merged configuration. In Crow it
also renders all three synthetic profiles and checks their actual distinct
hosts, replicas, resources and secret references.

These checks are Helm lint, **values** schema validation, offline rendering
and focused assertions. They are **not Kubernetes/Argo API schema validation,
SCC admission, registry reachability, deployment or business verification**.
The operator must validate actual cluster/controller versions and policies.

## Sources and maintenance limits

Public sources accessed **2026-12-30 through 2026-12-31**; review after
**2027-01-30** or earlier on
source/tool/controller changes. Crow maintainers own fixtures, helper and tests;
consumer CI/release/platform/data owners own target evidence and activation.
Helm 4.3.3 is the reviewed stable acquisition pin, separate from installed-CLI
compatibility. Recheck the latest stable release and upstream maintenance at
adoption and on stable-minor/security changes; offline compatibility cannot
establish continuing upstream support. Keep the acquisition pin current rather
than retaining a retired tool for reproducibility. Target-controller renderer
compatibility remains an independent operator check, not an inference from
local success or a reason to use an unmaintained fallback.
Checkout **v7.0.1**, Node24, is pinned in read-only PR verification to verified
commit `3d3c42e5aac5ba805825da76410c181273ba90b1`. Reselect and reverify at use;
no target Helm/OKD-version, SCC or Silver/Gold/Emerald equivalence is asserted.

- [Helm charts and values schemas](https://helm.sh/docs/topics/charts/),
  [maintenance policy](https://helm.sh/docs/topics/version_skew/) and
  [reviewed stable release](https://github.com/helm/helm/releases/tag/v4.3.3)
- [Argo Application and Helm inputs](https://argo-cd.readthedocs.io/en/stable/user-guide/application-specification/)
- [Kubernetes images](https://kubernetes.io/docs/concepts/containers/images/),
  [DNS subdomain names](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/#dns-subdomain-names),
  [probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) and
  [restricted security](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
- [OKD 4.19 image guidance](https://docs.okd.io/4.19/openshift_images/create-images.html)
- [GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax),
  [artifact API](https://docs.github.com/en/rest/actions/artifacts),
  [create reference](https://docs.github.com/en/rest/git/refs#create-a-reference) and
  [event behavior](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)
