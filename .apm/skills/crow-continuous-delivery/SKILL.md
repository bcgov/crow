---
name: crow-continuous-delivery
description: Author GitOps, GitHub Actions and Azure release/deployment pipelines for .NET, Java and PHP on B.C. OpenShift Silver, Gold and Emerald or .NET Windows VMs, with immutable artifact promotion and reviewed database orchestration; no activation or execution.
---

# Continuous Delivery Authoring

Use to build release/deployment pipelines, GitOps resources or a promotion plan,
not CI construction, schema design, platform selection or live operations.
The [agent](../../agents/crow-continuous-delivery.agent.md) defines the fixed
authoring-only tool and output boundary.

## Context-efficient loading

1. Always load [`modules/foundation.md`](modules/foundation.md).
2. Route by **confirmed actual hosting**, not language or an architecture
   default:
   - B.C. Private Cloud OpenShift Silver, Gold or Emerald with supported
     Linux-compatible .NET, Java or PHP images:
     [`modules/openshift.md`](modules/openshift.md) and
     [`modules/openshift-prerequisites.md`](modules/openshift-prerequisites.md).
     Check the actual target tier/version and prerequisites independently.
   - .NET on Windows VMs:
     [`modules/windows-dotnet.md`](modules/windows-dotnet.md).
     Establish IIS, Windows service or the actual supported process model.
   - Other OpenShift targets and unknown or unsupported host/runtime
     combinations: record a blocker for
     host-specific authoring; do not default to OpenShift or assume Windows
     containers are supported. Generic planning can continue with that limit.
3. For database change **yes or unknown**, load
   [`modules/database-releases.md`](modules/database-releases.md). Skip it only
   for an evidence-backed **no** after the foundation's
   [startup-writer inspection](modules/foundation.md#database-change-and-startup-writers).
   Additionally load
   [`modules/dotnet-migrations.md`](modules/dotnet-migrations.md) only for
   observed EF-based .NET migrations; .NET does not imply EF. Other mechanisms
   require actual repository evidence and the existing data owner.
4. Route the selected delivery mechanism, independently of hosting:
   - GitHub Actions release, verification or GitOps promotion workflows:
     [`modules/github-gitops.md`](modules/github-gitops.md) and the original
     [OpenShift resources](resources/openshift/README.md).
   - Azure release YAML or classic-release assessment/migration:
     [`modules/azure-release-pipelines.md`](modules/azure-release-pipelines.md).
     CD owns release jobs; [CI](../crow-ci-pipelines/SKILL.md) owns artifact
     production. Preserve peer stages and use one serial root-file writer
     for combined pipelines.
   - Jenkins deployment syntax is outside this initial scope; its existing
     CI route remains unchanged. Do not invent another provider.
5. When continuity requirements or supplied HA work apply, reference its
   [runbook and recovery guidance](../crow-high-availability/modules/deployment-and-recovery.md)
   and the service's existing criteria/compatibility matrix. HA and solution
   architecture documents are read-only evidence, not implementation
   approval. CD is not an HA JSON consumer: reject another consumer's handoff
   as authority and do not change its schema.
6. Prefer the confirmed existing release record; otherwise adapt the
   [release review checklist](templates/release-plan-template.md) to the
   foundation's service path. This is not a mandatory new schema, parser or
   handoff protocol.

## Workflow

Inspect permitted evidence and prior decisions; establish safe output effects;
resolve material questions; implement the selected pipeline/configuration
outputs and record artifact, promotion, database, verification and recovery
decisions; write only declared nonactivating outputs; then
perform trusted local static checks and report remaining operator work.
Apply the canonical [interaction contracts](../crow-agent-skill-authoring/modules/interaction-contracts.md)
for preservation, confidence, resumption and reporting.

## Completion gate

Routes reflect actual evidence; the record covers all applicable checklist
items or identifies blocking inputs; configuration drafts cannot activate
through their write; local checks and change-scope review are explicit.
Neither authored configuration nor a passing static check establishes live
approval, deployment readiness or operational success.
