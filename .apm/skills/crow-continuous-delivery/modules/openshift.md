# OpenShift delivery planning

Load for a Java, .NET or PHP application delivered to B.C. Private Cloud
OpenShift Silver, Gold or Emerald. This module
adds OpenShift orchestration requirements to the shared
[foundation](foundation.md). It plans; it does not deploy.

## Authoring only

Every action below is **proposed, not executed**. The operator owns execution.
Do not run `oc` or any live call, and do not merge, push, sync, refresh or
activate anything. Helm/Kustomize are allowed only as identified trusted offline
static validators under the foundation's rules, with local pinned inputs and
no plugins, remote resolution, generators or network access.
A plan states each action, the actor who
performs it, and the evidence that would show it worked. No confirmation turns
a proposal into an agent-executed action.

Load [openshift-prerequisites.md](openshift-prerequisites.md) first. Anything it
lists as Unknown stays an operator confirmation gate; never fill it with an
assumed or realistic-looking value. Use placeholders in examples.

Do not claim that Silver, Gold and Emerald behave alike, and do not state a
numeric uptime or recovery guarantee. Continuity design belongs to
[high availability](../../crow-high-availability/modules/deployment-and-recovery.md).
Use the foundation's [provider ownership boundary](foundation.md#promotion-and-control-ownership).
CD authors the delivery configuration and jobs using
[GitHub/GitOps](github-gitops.md) or [Azure](azure-release-pipelines.md).
Start from the original [chart/Application/workflow resources](../resources/openshift/README.md),
not copied private templates. Keep the controller as the workload's deployment
writer when GitOps is selected; a pipeline must not also apply those resources.
Resolve [pod classification and metadata](openshift-prerequisites.md#pod-classification-and-metadata)
for every application and migration workload. The chart's `targetTier` is an
explicit reviewed input, never a guess from an environment name; metadata
placement and policy evidence are separate from successful offline rendering.

Scope: Java, PHP and Linux-compatible modern .NET containers. Windows
containers on OpenShift are not covered, and no node setup is invented for
them. Windows-only .NET follows [Windows .NET](windows-dotnet.md).

## 1. Artifact identity and promotion

- Build once. Record the image **digest** and its provenance: source revision,
  build identity, and references to test and scan results. A tag is a label,
  not an identity; digests are immutable
  ([Kubernetes images](https://kubernetes.io/docs/concepts/containers/images/)).
- Promote the same digest to each environment. Do not rebuild per environment.
  Environments differ in configuration, not in image content.
- Trace where the chart/template actually consumes that digest. An unused
  digest-valued key does not pin the rendered image. Record the tracked
  configuration revision and its resolved review commit; a movable branch
  or tag alone is not the reviewed configuration identity.
- A component that selects or rewrites images on its own (for example a
  tag-following updater) bypasses the reviewed artifact decision. Flag it as a
  consequence for the operator to accept or remove; do not rely on it for
  promotion evidence.
- The digest must be pullable from the target's registry path. That is an
  operator confirmation, including for any separate recovery target.

## 2. Controller ownership

- Establish **one owner per resource**: a GitOps controller or a direct
  deployment process. Mixed ownership is drift by design; report it.
- Establish the controller type, version and permissions from the operator.
  Do not infer settings from product documentation.
- Review, per target, the configured sync policy, prune, self-heal, retry
  limit and backoff, ordering waves or hooks, and refresh path. A retry policy
  may be configured; judge its limit and whether a repeat can re-run side
  effects. Do not state that retries never happen, or that they always do
  ([Argo CD automated sync](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/)).
- Treat prune and self-heal as reviewed decisions. Propose them off for
  stateful or hard-to-recreate resources unless the owner accepts the effect.
- Live differences from the desired state are reconciled by a reviewed change
  to the desired state, never by hand-patching the live object.

## 3. Activation rule: write effect decides

Apply the foundation's [write-effect gate](foundation.md#evaluate-the-effect-of-every-write).
OpenShift-specific consumers include controllers, application generators,
image updaters, webhooks and branch-triggered pipelines. Unknown consumption
requires a **confirmed nonactivating** draft location or chat-only blocked
output; a directory named "draft" is not evidence.

Trace every Application source, chart, value file, base/overlay and included
input, including parent-relative or external references. Identify all consumers
of a shared changed input and effective value precedence, not just files below
the requested directory. Use the actual controller/chart version and
[Helm input rules](https://argo-cd.readthedocs.io/en/stable/user-guide/helm/);
this is not permission to fetch or render unapproved remote inputs.
Inspect bootstrap/helper effects and ownership before proposing their use;
their presence is neither an approved procedure nor proof of a competing writer.

## 4. Approvals, access and secrets

- Separate who builds, who promotes, who approves and who can write the
  manifest source. Production changes need a recorded approver; do not invent
  roles or approvals.
- A write credential for a pipeline should be scoped to the one manifest source
  it must change. Confirm its scope; do not widen it in a plan.
- Plans carry secret **references** only. Never output secret values, tokens,
  keys, kubeconfigs or certificates, and keep them out of the manifest source.
  Confirm the delivery mechanism for each target.

## 5. Databases

- For `DB=yes` or `DB=unknown`, consume [database-releases.md](database-releases.md).
  Do not restate it.
- Do not propose automatic database changes in controller sync hooks.
  Schema changes run as one reviewed, operator-owned step
  with a single coordinator, separate from replica startup. Entity Framework
  migrations may use [.NET migrations](dotnet-migrations.md).
- Compatible schema sequencing is owned by
  [Data Architecture](../../crow-data-architecture/modules/model-change.md).

## 6. Health, failure and recovery

Record the actual rollout strategy and persistent-volume constraints; apply
the existing [container continuity criteria](../../crow-high-availability/modules/hosting/orchestrated-containers.md).
Do not infer continuity from replicas or change storage/strategy from CD.

Keep four signals separate and name the owner of each:

1. **Reconciliation:** the controller reports the desired state was applied.
2. **Rollout:** replacement workloads started and became ready.
3. **Container probes:** startup, liveness and readiness are narrow container
   signals ([probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/)).
   Liveness should indicate unrecoverable failure only; record whether
   readiness depends on downstream services as a design decision.
4. **Business criteria:** agreed outcomes with an observation window, a
   threshold and a decision owner. Passing 1–3 does not establish this one.

Bound failure in advance: observation window, stop conditions, retry limits and
who may call abort. Recovery is a **reviewed desired-state change** (revert to a
previous reviewed digest or revision, or a forward fix) applied by the
operator through the owning controller or process. Controller-specific rollback
commands may be unavailable under some sync settings; verify with the operator.
Application recovery does not reverse database changes. For irreversible
effects, plan forward or compensating recovery per
[deployment and recovery](../../crow-high-availability/modules/deployment-and-recovery.md).

## Plan checklist

Artifact digest and provenance; target and operator-confirmed unknowns; resource
owner and reviewed controller settings; activation evidence; approvers and
credential scope; pod metadata/classification; secret references; database coordination; the four signals;
abort and recovery decisions; and a statement of checks not performed.
