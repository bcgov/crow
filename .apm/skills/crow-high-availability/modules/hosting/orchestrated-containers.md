# Orchestrated containers

Identify the actual platform/version, workload controller, routing data plane,
capacity/quotas, placement and operator ownership. Apply Kubernetes/OpenShift
terms only when observed; map equivalent controls on another orchestrator.

Assess desired versus supplied actual replicas, placement/failure domains,
requests/limits, replacement concurrency and surge/unavailable settings,
startup/warm-up and scheduling capacity while a unit is unavailable.
Autoscaling cannot replace measured headroom or guaranteed surge capacity.

For Kubernetes Deployments, record the actual rollout strategy. During a
`Recreate` upgrade, old Pods end before the new revision's Pods are created;
that Deployment alone does not establish uninterrupted service. This ordering
does not guarantee at-most-one execution after other replacement events.

Trace readiness/admission, endpoint withdrawal and proxy propagation,
pre-stop behavior, application signal handling, worker drain and force-kill
deadline as one timeline. Endpoint removal and application shutdown can race.
Derive any wait/margin from measured behavior; a fixed sleep is not a
continuity guarantee. Termination hooks may share the same total grace budget.

Distinguish rollout controls from voluntary-disruption controls; a disruption
budget alone does not establish safe application rollout. Include failed
readiness, image start failure, force termination and insufficient scheduling
capacity in the proposed rehearsal.

Persistent volumes, shared stores, jobs and singleton migrations retain their
own coordination/compatibility requirements. Replicated pods do not make a
single-instance state dependency highly available.

Record actual volume access modes, driver, placement and attach/detach
constraints. `ReadWriteOnce` is node-scoped and can allow multiple Pods on the
same node; it is not a single-Pod or single-writer guarantee. Neither a rollout
deadlock nor safe overlap follows from that label alone. Resolve continuity
and data-writer constraints from the actual workload and storage evidence.

Use the platform version's authoritative documentation, such as
[Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)
and [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/).
The [Recreate upgrade behavior](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#recreate-deployment)
and [volume access-mode semantics](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#access-modes)
were reviewed 2026-12-29; recheck against the observed target version.
Record the observed configuration identity and source review dates. Do not
write manifests or execute cluster commands from this workflow.
