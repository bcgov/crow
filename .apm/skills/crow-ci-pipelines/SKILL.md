---
name: crow-ci-pipelines
description: Assess, troubleshoot, and author Java, .NET, or PHP artifact-producing CI in GitHub Actions, Azure Pipelines, or Jenkins; migrate classic Azure builds and route existing release requests to CD.
---

# CI Pipelines

Use for application CI: restore, build, test, scan, package and publish
artifacts. Authoring YAML does not authorize provider changes,
pipeline runs, database changes or deployments. Database refreshes and
unrelated operations remain out of scope.

CI creates artifacts; [Continuous Delivery](../crow-continuous-delivery/SKILL.md)
owns release/deployment pipelines and classic-release migration. Legacy CI
requests for combined pipelines or release migration remain recognized:
inspect their dependencies and offer the explicit CD handoff before release
writes. Do not silently drop release work or label a build-only result a
completed combined request. Preserve CD stages and use one serial root-file
integration owner, preferably with separate build/release templates.

## Route by evidence

1. Read [`modules/foundation.md`](modules/foundation.md) on every CI task.
   Inspect the repository root, workflow locations, build manifests, runtime
   pins, test projects, tool availability, and existing branch protection.
   A repository may intentionally run multiple CI providers: do not choose
   one merely because a marker file exists.
2. Load [`modules/github-actions.md`](modules/github-actions.md) for
   `.github/workflows/` or an explicitly requested GitHub workflow.
   Load [`modules/azure-pipelines.md`](modules/azure-pipelines.md) for
   Azure YAML, classic assessment, or a classic-to-YAML migration.
   For Azure release authoring/migration, offer CD rather than loading and
   executing a second author's workflow. The
   [old module path](modules/azure-release-migration.md) remains a compatibility
   pointer.
   Load [`modules/jenkins.md`](modules/jenkins.md) for a `Jenkinsfile`
   or an explicitly requested Jenkins pipeline. Load multiple provider
   modules only when multiple providers are in scope.
   Load [`modules/optimization.md`](modules/optimization.md) when authoring
   or migrating CI, or when build speed or parallelism is in scope.
3. For a .NET solution/project, load the existing
   [`.NET CI module`](../crow-application-development/modules/dotnet/testing-ci.md).
   For a Java Maven/Gradle project, load the existing
   [Java CI module](../crow-application-development/modules/java/testing-ci.md);
   confirm it builds Java rather than assuming all JVM builds do. In a
   PHP project, load the
   [PHP CI module](../crow-application-development/modules/php/testing-ci.md).
   In a polyglot repository, load only the languages in scope.
4. Add future languages by routing their application-development CI module,
   without weakening the common gate or duplicating provider guidance.
   Unknown technologies require discovery, not invented commands.
5. Only when Sonar scanning is part of a requested build or separate scan, load
   [`../crow-sonar-scan/modules/project-version.md`](../crow-sonar-scan/modules/project-version.md)
   to resolve `sonar.projectVersion` for the **target application**. This
   module supplies version discovery, not authorization to invoke the
   Sonar MCP scanner while authoring a pipeline. If no supported version
   source is found, omit the optional property and report why; do not
   invent a version or silently use Crow's package version.

## Interview

Briefly explain each relevant choice and ask only for unknowns:

- New CI (optionally with a CD-authored Azure YAML deployment pipeline); convert a
  classic build while retaining its classic release (deployment stays
  unchanged); or convert both build and release to Azure YAML. Explain that
  CD authors the release slice; YAML does not run it or configure external approvals.
- Repository/clone and solution/project paths, existing definitions and
  representative run logs. Inspect accessible evidence before asking again.
- Agent OS and whether Windows agents are self-hosted; number of usable
  agents, concurrent job capacity and shared hosts. Unknown capacity does
  not block a provisional parallel design based on project dependencies and
  build/test commands.
- Whether Sonar is required. An inline scan runs with the build; offer it only
  when straightforward. Otherwise recommend a separate nightly scan, which
  runs independently but may lag a build's revision. Ask whether a separate
  scan must block the parallel build or promotion; do not assume it does.
  Never silently remove or weaken an existing required gate.
- For self-hosted Windows Azure builds, explain the guarded cleanup template's
  benefits and limits. Enable it only after validation on the target or a
  representative agent confirms later post-job inputs and credential cleanup
  are preserved; allow the user to opt out.

## Modes

- **Assess:** inventory triggers, stages, builds, tests, scanners, artifacts,
  permissions and observed failures; distinguish measured behavior from
  guessed intent. For classic Azure definitions, request detail when listing
  tools expose only names and identifiers.
- **Troubleshoot:** reproduce the failing command when safe, identify the
  earliest failed stage and its root cause, and repair the pipeline without
  bypassing a failing check.
- **Author:** confirm runner/toolchain, triggers, branch policy, required
  gates, all existing unit/integration/UI suites, and
  any database-change assets before adding the smallest valid provider
  configuration. Identify the target artifact and consumer requirements; for
  new parallel Azure builds, use the routed single-drop default when no
  alternative is specified. Default to wiring every runnable existing suite and
  packaging applicable database changes; investigate missing infrastructure
  rather than silently skipping a suite. Request approval for consequential
  security or publication changes.
- **Migrate:** inventory the classic build and release process; implement the
  build slice and pass the release mapping to CD through its explicit handoff.
  Retain the classic release when requested.
  Compare builds and releases when authorized and safe; cut over only after
  artifact, deployment and control parity and rollback are verified and
  approved. Do not silently drop deployment or operations jobs.

## Completion gate

The selected provider and language modules reflect evidence; generated
configuration passes available lint and build checks; all discovered
automated suites and applicable database assets are accounted for; required
reports and quality gates fail closed; deployment controls and any provider
run, permission change, or migration parity not verified remain outstanding.
