---
name: crow-application-architecture
description: Design or review application architecture using technology-routed guidance. Use for application boundaries, project structure, deployment, and cross-cutting concerns; includes .NET, Java, and PHP web guidance.
---

# Application Architecture

Use this skill when designing a new application or making a structural change to an existing one. Database topology is out of scope; data modelling is handled by the Crow Data Architecture Agent.

## Context-efficient loading

1. Inspect only the repository manifests and entry points needed to identify the application type.
2. Load [`modules/principles.md`](modules/principles.md) for every application.
3. Load [`modules/unicode-and-utf8.md`](modules/unicode-and-utf8.md) for every application.
4. Load [`modules/minimal-change.md`](modules/minimal-change.md) when selecting an implementation, abstraction, dependency, or boundary.
5. Load [`modules/impact-analysis.md`](modules/impact-analysis.md) when changing shared behavior or a public contract.
6. Load [`modules/dotnet.md`](modules/dotnet.md) only when a solution contains `.sln`, `.slnx`, `.csproj`, `.vbproj`,`.fsproj`, or `global.json`.
7. Load [`modules/aspnet-core.md`](modules/aspnet-core.md) only for ASP.NET Core web, API, Razor, Blazor, or hosted SPA projects.
8. Load [`modules/java.md`](modules/java.md) for Java source or Maven/Gradle Java manifests (`pom.xml`, `build.gradle`, `build.gradle.kts`); verify the module is Java rather than Kotlin-only or another JVM language.
9. Load [`modules/java-web.md`](modules/java-web.md) for Java HTTP/Servlet, Spring MVC, Jakarta EE web, embedded server, or WAR deployments. Inspect the actual container and packaging before applying container-specific advice.
9a. Load [`modules/php.md`](modules/php.md) for PHP source or a PHP `composer.json`; verify the affected component is PHP in a mixed repository. Add [`modules/php-web.md`](modules/php-web.md) only for PHP HTTP, API, or server-rendered web workloads.
10. Load [`modules/platform-alignment.md`](modules/platform-alignment.md) only when the application provides or consumes a shared capability, canonical register, public service, integration adapter, or other one-to-many dependency.
11. Load [`modules/zero-trust.md`](modules/zero-trust.md) only when the application has a meaningful identity, device, workload, resource, transaction, privileged, network, API, external-decision, or cross-service trust boundary.
12. Load [`modules/service-responsibilities.md`](modules/service-responsibilities.md) when software affects a person's outcome, information stores or derived copies are in scope, or a service spans multiple channels. Apply only the relevant sections.
12a. Load [`modules/stateful-invariants.md`](modules/stateful-invariants.md) when designing state transitions, financial/inventory balances, tenant-scoped operations, concurrent mutations, retries, distributed effects, or privileged tool actions.
13. For another technology, add a sibling module and route to it here. Do not expand the default context with unrelated stacks.
14. For release/deployment pipeline and GitOps authoring, route to
    [Continuous Delivery](../crow-continuous-delivery/SKILL.md). Keep hosting
    choices and application boundaries here; keep continuity criteria with
    [High Availability](../crow-high-availability/SKILL.md).

If the application uses multiple technologies, load only the modules for components affected by the current decision.

## Workflow

1. Establish the application type, trust boundaries, deployment unit, expected scale, availability needs, and integration points.
2. Apply the minimal-change decision ladder and record why a more complex option is necessary.
3. Select the smallest architecture that satisfies those constraints.
4. Define project/module boundaries and dependency direction before choosing implementation libraries.
5. Place authentication, authorization, validation, observability, resiliency, and operational health in the design rather than deferring them to remediation.
6. Record important decisions and rejected alternatives in the repository's established ADR format.
7. Verify end-to-end Unicode/UTF-8 readiness across input, storage, processing, search, integration, export, and rendering boundaries.
8. Verify the proposed structure against the relevant technology module and existing deployment constraints.
9. When the impact-analysis module is routed, record affected callers, contracts, tests, graph/search bounds, and blind spots.
10. When the platform-alignment module is routed, record the conditional role classification, one-to-many impact, reuse decision, data custodian and sharing spectrum, narrow-question API choice, contract owner/versioning, and dependency degradation behavior with evidence and confidence.
11. When the Zero Trust module is routed, inventory protected resources and access paths, identify enforcement points, define least-privilege scope and duration, specify revocation and degradation behavior, document time-bound exceptions, and record only evidence-supported measures.
12. When service responsibilities are routed, record applicable decision-review, information-lifecycle, or cross-channel continuity paths with owners, evidence, unknowns, and verification; do not infer legal authority or operational capacity.
13. When stateful invariants are routed, source each rule, enumerate all writers and transaction boundaries, and verify that the proposed enforcement holds across concurrent, retried, failed and alternate-entry execution paths.

## Security integration

Security is an architectural input. For .NET, Java, and PHP web applications, load only the relevant modules from `../crow-security-review/modules/`:

- Always consider `auth-and-access-control.md`, `framework-security-config.md`, and `secrets-and-credentials.md`.
- Add `api-and-session-security.md` for HTTP APIs, browser sessions, cookies, CORS, JWT, or rate limiting.
- Add `data-flow-sinks.md` when untrusted input can reach SQL, files, commands, redirects, or outbound HTTP.
- Add `crypto-and-transport.md` for cryptography, keys, certificates, or custom transport configuration.
- Add `deserialization-and-integrity.md` for external payloads, webhooks, artifact integrity, or polymorphic serialization.
- Add `frontend-spa-security.md` only when a SPA is present.
- Add `java-containers.md` for an embedded or external Java web container, including Tomcat, Jetty, Undertow, or a Jakarta EE server.
- Add `php-runtime.md` for PHP web runtime, Composer, or deployment configuration.

Treat these modules as design acceptance criteria, not a post-build checklist.
