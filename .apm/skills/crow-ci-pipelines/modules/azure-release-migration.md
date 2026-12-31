# Azure release authoring compatibility route

The canonical deployment and classic-release migration contract is now
[CD Azure release authoring](../../crow-continuous-delivery/modules/azure-release-pipelines.md).
Its original numbered rules, classic mapping table and references are
preserved there. This path remains available to existing links.

CI continues to recognize classic-release and combined-pipeline requests.
Inspect artifact/build dependencies, preserve existing release behavior, and
offer the explicit [CD handoff](../../../agents/crow-ci-pipelines.agent.md).
Do not silently drop release work, implement a second release-authoring
workflow as CI, or launch CD automatically.

CI owns build/test/scan/package/publication; CD owns release/deployment
definitions. For combined YAML, choose one serial root-file writer and
preserve peer-owned stage templates. No authoring request or handoff grants
provider configuration, activation, deployment, database execution or cutover.
