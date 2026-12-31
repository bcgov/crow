# Windows .NET release authoring

Use for Windows .NET deployment requirements with the
[delivery foundation](foundation.md). CD authors requirements and reviewed,
nonactivating outputs only; confirmation never permits live deployment,
database, VM or provider execution, or service start/restart. A release record
is not approval.

## Evidence and nonactivation

- Windows outputs include explicitly agreed nonactivating release pipelines,
  lifecycle/deployment scripts and existing application/hosting configuration,
  such as an observed `web.config`. Use only secret references or unmistakable
  placeholders; never copy existing secret values into a draft.
  Prefer owner-supplied redacted or key-only configuration through an approved
  route; request only needed non-sensitive settings/references. Key names can
  also be sensitive. This grants no provider/variable-group retrieval authority.
  If a full export was already supplied, do not reproduce or retain its
  values; apply [sensitive-input handling](foundation.md#static-validation-and-reporting)
  and request the minimal redacted view.
  CD may author narrowly scoped PowerShell or verified supervisor commands
  from observed mechanics. Do not invent a supervisor, installer, DSC
  framework or deployment schema. Host/runtime installation and OS servicing
  remain outside scope. Parse/lint authored scripts; never run, import or
  dot-source them, even with a claimed dry-run flag.
- Record source, branch/revision, artifact identity, target deployment unit,
  supervisor, owner and observed controls. Label target facts `Verified`,
  `Inferred` or `Unknown`; a documented option is not a verified target.
- Apply the foundation's [write-effect gate](foundation.md#evaluate-the-effect-of-every-write)
  to every output, including any configuration consumed by a local supervisor.
- Unknown supervision blocks host-specific authoring. Retain generic
  requirements rather than inventing service, IIS or orchestrator controls.
  Validation uses only identified trusted offline static linters; do not run
  deployment tools, arbitrary scripts/plugins, generators, network fetches or
  live connections.

## Discover prerequisites before selecting mechanics

- Distinguish modern .NET from .NET Framework and web workloads from workers.
  Identify the actual hosting model; Generic Host shutdown behavior and modern
  publishing options do not apply automatically to .NET Framework. EF6 does
  not establish which runtime family is used.
- Establish target framework, Windows version, architecture/RID, native
  dependencies and runtime servicing owner. For modern .NET, establish
  publish mode: framework-dependent
  output needs compatible installed runtime components; a development SDK is
  not evidence of server prerequisites. Self-contained output includes its
  runtime, not every native prerequisite, and runtime fixes require a newly
  reviewed artifact rather than mutating an existing promoted release.
- Verify the target-version Windows/runtime support intersection and required
  runtime flavour. Single-file, ReadyToRun and AOT are publishing choices, not
  supervisors or continuity guarantees.
- Only for evidenced ASP.NET Core on IIS, establish Module/Hosting Bundle needs,
  pool identity, process architecture, replacement/file-lock handling and
  routing controls. Overlapped recycling does not prove uninterrupted service.
- For evidenced .NET Framework ASP.NET/System.Web on IIS, verify the installed
  supported Framework/ASP.NET IIS components, application-pool CLR,
  architecture and pipeline-mode compatibility. Do not prescribe ASP.NET Core
  Module, modern publishing or Generic Host mechanics for that workload.
  Missing version-specific lifecycle/support evidence blocks dependent drafts;
  installing or servicing the runtime remains outside CD.
- Only for an evidenced Windows Service, establish service lifetime
  integration, logon/control rights, content root, startup/failure policy and
  shutdown deadlines. For modern .NET web services identify the actual server
  (for example Kestrel or HTTP.sys),
  endpoints, TLS and certificate access; development HTTPS certificates are
  not service certificates. A service's running state is not readiness.
- For another supervisor, require its documented lifecycle and admission
  controls. A container artifact establishes neither a Windows hosting target
  nor an orchestrator; do not change hosting to fit a preferred pattern.

## Artifact identity and access

- Reuse the [CI artifact contract](../../crow-ci-pipelines/modules/foundation.md):
  promote the same approved, pinned artifact, not a deployment-time rebuild.
  Record source/build identity, tool/runtime pins, required contents and
  separately controlled configuration identity. Verify the received digest
  against a trusted release manifest and required provenance/signing policy;
  a matching digest alone does not authenticate its publisher.
- The application identity cannot modify released binaries. Grant only
  required read/execute access; isolate necessary writable state, logs and
  temporary files from replaceable release directories. Scope deployment
  writes to the intended unit and certificate/private-key access to the
  identities that require it. Keep secrets out of packages and release records.
- Ordinary application credentials must not hold schema-administration
  privileges. Route schema changes through the
  [database release contract](database-releases.md) and
  [.NET migration requirements](dotnet-migrations.md).

## Lifecycle, health and recovery requirements

Use the canonical [Windows/.NET continuity deltas](../../crow-high-availability/modules/dotnet.md)
and [continuity/runbook contract](../../crow-high-availability/modules/deployment-and-recovery.md),
not a competing continuity procedure. An HA report is evidence only; CD is not
an HA consumer-JSON workflow and the report grants no execution authority.

- Name the owner and observable gates for admission removal/propagation,
  request drain, stopping worker acquisition, in-flight work recovery,
  long-lived connections, warm-up and readmission. Reconcile application
  cancellation with actual supervisor deadlines and forced termination.
  Require bounded restart/failure handling rather than a loop hiding failure.
- Separate readiness from liveness and verify the actual probe consumer.
  An empty health endpoint is not dependency readiness; `Degraded` returns
  HTTP 200 by default. Require bounded, nonmutating checks and representative
  operation criteria; process status or one successful probe is insufficient.
- Missing compatibility, approval or recovery prerequisites block dependent
  authoring. Specify failure/timeout abort criteria and retained compatible
  artifacts. Binary reversal does not reverse schema, data or external effects;
  follow the shared database contract instead of inventing automatic rollback.

## Pipeline implementation and authoring acceptance

Apply the foundation's [provider ownership boundary](foundation.md#promotion-and-control-ownership).
Use [Azure release authoring](azure-release-pipelines.md) for the actual
producer/run download, protected environments and release jobs. Author the
evidenced lifecycle sequence: verify trusted artifact integrity and expected
contents before replacement; remove admission/drain; stop the confirmed
supervisor; stage immutable versioned content and separately supplied
configuration; switch only after prerequisites; warm up and verify before
readmission. Scope writes to the approved application unit and reject missing
or unexpected paths. Preserve retained compatible releases and operator
recovery decisions. No generic IIS/service default, broad filesystem cleanup,
runtime install, automatic schema rollback or success-shaped error catch.
These authored steps are not provider validation or classic/YAML parity.

Review that unknown supervision blocks host-specific output; missing runtime
or integrity evidence blocks dependent output; binary-write/schema-admin
privileges are rejected; and failed readiness/drain gates cannot become
activation, automatic reversal or an unsupported continuity claim.

## Public sources

Reviewed 2026-12-29: `Verified` documentation behavior, not target readiness.
Recheck the actual target's versioned documentation and lifecycle when inputs
change; do not derive support from generic article minimums or example pins.

- [.NET publishing modes](https://learn.microsoft.com/en-us/dotnet/core/deploying/)
- [.NET Windows prerequisites](https://learn.microsoft.com/en-us/dotnet/core/install/windows)
- [.NET Framework deployment](https://learn.microsoft.com/en-us/dotnet/framework/deployment/)
- [ASP.NET Framework/IIS integration modes](https://learn.microsoft.com/en-us/iis/application-frameworks/building-and-running-aspnet-applications/aspnet-integration-with-iis)
- [ASP.NET Core hosting options](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/?view=aspnetcore-10.0)
- [IIS hosting](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/iis/?view=aspnetcore-10.0)
- [Windows Service hosting](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/windows-service?view=aspnetcore-10.0)
- [Generic Host lifecycle](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/host/generic-host?view=aspnetcore-10.0)
- [Health checks](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/health-checks?view=aspnetcore-10.0)
