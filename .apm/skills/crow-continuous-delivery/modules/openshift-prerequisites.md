# OpenShift deployment prerequisites

Load before planning a change for a B.C. Private Cloud OpenShift target. This is
a maintained prerequisite checklist, not a hosting catalogue and not the
authority for a target's entitlements. Use it to decide what the operator must
confirm. Do not use it to answer those questions from memory.

- last_confirmed: 2026-12-29 (public sources inspected on this date; see
  [Evidence limits](#evidence-limits))
- review_after: 2027-03-29, or earlier when a listed source changes, a user
  supplies contradictory evidence, or a plan depends on a difference below
- owner: Crow maintainers
- reverify_at_use: always, for every target-specific item in the table

## Public tier differences (high level, dated)

The public hosting-tier pages describe Silver, Gold and Emerald as **different**
offerings. Do not assume equivalent capabilities, networking, availability or
operations across them, and do not reuse one tier's answers for another.
As of the date above, the public pages describe differences in these areas:

- disaster-recovery and failover arrangements (Gold is described with a
  separate recovery cluster; the others are not);
- platform upgrade policy and cadence;
- permitted data handling and classification;
- egress, administrative access and interoperability with other hosting;
- Emerald's integration with virtual-machine workloads.

Read the sources for detail; do not copy figures into plans. Availability
targets, capacity limits and similar numbers are volatile and are not repeated
here.

Sources: [hosting tiers table](https://github.com/bcgov/platform-developer-docs/blob/main/src/docs/platform-architecture-reference/hosting-tiers-table.md),
[hosting tiers overview](https://digital.gov.bc.ca/technology/cloud/private/products-tools/hosting-tiers/),
[Argo CD usage](https://github.com/bcgov/platform-developer-docs/blob/main/src/docs/automation-and-resiliency/argo-cd-usage.md),
[Argo CD automated sync](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/).

## Operator confirmation gates

Each row is **Unknown until the operator confirms it for the named target**.
Record the answer, who gave it, and the date. A missing answer blocks only the
plan steps that depend on it; say which.

| Confirm | Why it matters to a plan |
|---|---|
| Target cluster/tier per environment, and the data classification it must hold | Differences above change what is permitted and which options exist |
| Whether the application needs failover or recovery and what the owner accepts | DR targets are separate deployment targets, not a copy of one deployment |
| Delivery controller in use, its instance, version, owner and permissions | Controller behaviour and settings are version- and instance-specific |
| Watched manifest source, branch/revision/path and any other watchers | Needed by the activation rule in [openshift.md](openshift.md) |
| Sync, prune, self-heal and retry settings actually configured | Defaults differ by version; do not infer them from documentation |
| Registry and pull path reachable from the target, and digest availability there | A digest valid in one registry is not proven pullable from another |
| Who may approve, who may write the manifest source, and credential scope | Least-privilege design depends on real roles |
| How application secrets reach the workload, and who owns rotation | Secret mechanisms are per-target; plans carry references only |
| Database ownership, operator availability and who coordinates schema changes | Consumed through [database-releases.md](database-releases.md) |
| Network, egress and firewall dependencies of the application | Internal prerequisites; never answer by guess or from public pages |
| Admission policies, quotas and operator versions that could reject a manifest | Rejection is discovered by the operator, not by static review |
| Required pod metadata for each workload kind, classification owner and current accepted values | Apply the [pod-classification gate](#pod-classification-and-metadata) to application and migration pods independently |

If the user cannot answer, record the item as Unknown and continue only with
plan content that does not depend on it.

Any unresolved applicable required row leaves a **draft with open gates**,
not a ready release or deployable configuration. Apply the foundation's
[promotion/control gate](foundation.md#promotion-and-control-ownership).

Windows containers on OpenShift are outside this capability's coverage, and a
confirmation does not add coverage. Windows-only .NET follows
[Windows .NET](windows-dotnet.md). Linux-compatible modern .NET containers are
covered like any other supported runtime.

## Pod classification and metadata

`last_confirmed: 2026-12-30`; `review_after: 2027-01-30`;
`reverify_at_use: always`. Crow's Emerald profile models an operator-confirmed
requirement: every pod, including migration Job pods, needs a `DataClass`
label with exactly `Low`, `Medium` or `High`. The accountable application/data
owner chooses the classification; never infer or default it. Before authoring
for a named target, reconfirm the key, accepted values, affected workloads and
actual enforcement with its operator. Missing evidence blocks readiness.
Public hosting/network documentation alone does not establish that contract.

Labels belong on `spec.template.metadata.labels` for Deployments and Jobs,
not merely on their owning object's metadata. Review migration metadata
separately; do not inherit application classification automatically.
Silver and Gold need their own policy confirmation; no equivalent requirement
is asserted for them.

The original chart requires a confirmed merged `targetTier`; its shipped
placeholder is not a real tier. Set it in each adopted environment or in
reviewed chart defaults only when genuinely shared. No distributed environment
file supplies a classification or real tier default. Extra pod labels cannot
replace generated identity labels or use the exact `kubernetes.io/` and
`k8s.io/` prefixes.
The chart's optional `DataClass` field accepts the same three values whenever
present, without requiring its presence on other tiers.

The separate migration starter has a pod-label placeholder. After adoption,
its completion is a release-plan/operator gate, not an automated Job validator
provided by Crow. Retain it for Emerald; omit it on another tier only after
that target's policy is confirmed.

Classification metadata does not create network permissions or prove
admission/connectivity. Do not derive routes, network policy or internal
configuration from a classification value.

## Evidence limits

- The public tier pages carry 2024 revision dates and disagree with themselves
  in places (for example, availability statements). Treat them as dated,
  partial evidence; this is a limitation of the evidence, not a claim that
  every statement is wrong.
- Published documentation pages can lag their repository source; confirm the
  current text when a plan depends on it.
- A hosting comparison worksheet is a selection aid. It is not authorization
  for a target and not current evidence of its configuration.
- Controller behaviour here comes from the upstream Argo CD documentation and
  the B.C. platform pages. The version running on a target is unconfirmed;
  check the vendor's documentation for that version.
- Internal networking, entitlement and operations details are not public and
  are not asserted in this module; the operator supplies them.

## Maintenance

On review: re-read each source above, record contradictions, update
`last_confirmed` only after inspecting them, and remove statements that a
source no longer supports. Add no value that is not tied to a source link.
