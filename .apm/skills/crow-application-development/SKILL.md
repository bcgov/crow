---
name: crow-application-development
description: Implement and evolve applications with technology-routed engineering practices. Use for production code, APIs, tests, persistence, containers, and CI; includes .NET, Java, and PHP secure-by-default guidance.
---

# Application Development

Use this skill while implementing or changing an application. Data architecture and data modelling are handled by the Crow Data Architecture Agent; safe persistence implementation is included.

When supplied an availability handoff, apply the
[consumer gate](../crow-high-availability/modules/verification-and-handoffs.md#handoff-envelope-and-owners)
with consumer ID `crow-application-development` before its scoped production
changes. This optional contract preserves approved continuity constraints;
it is not deployment or traffic-execution authority.

## Context-efficient loading

1. Inspect manifests and the affected entry point to identify the technology and workload.
2. Load [`modules/foundation.md`](modules/foundation.md) for every change.
3. Load [`modules/unicode-and-utf8.md`](modules/unicode-and-utf8.md) whenever the change reads, writes, validates, compares, searches, serializes, stores, exports, imports, or renders text.
4. Load [`../crow-application-architecture/modules/minimal-change.md`](../crow-application-architecture/modules/minimal-change.md) when choosing an abstraction, dependency, platform feature, or custom implementation.
5. Load [`../crow-application-architecture/modules/impact-analysis.md`](../crow-application-architecture/modules/impact-analysis.md) for bug fixes or changes to shared behavior, routes, events, or public contracts.
6. For .NET, load [`modules/dotnet/foundation.md`](modules/dotnet/foundation.md).
7. Add only the modules required by the task:
   - [`modules/dotnet/aspnet-core.md`](modules/dotnet/aspnet-core.md) for HTTP, MVC, Razor, Blazor, API, auth, middleware, or hosted SPA work.
   - [`modules/dotnet/persistence.md`](modules/dotnet/persistence.md) for EF Core, Dapper, SQL, migrations, or transactions.
   - [`modules/dotnet/testing-ci.md`](modules/dotnet/testing-ci.md) for tests, packages, builds, containers, or pipelines.
   - [`modules/api-contracts.md`](modules/api-contracts.md) for creating, changing, or modernizing a REST or SOAP API in any supported technology.
8. For Java source or a Maven/Gradle Java project (`pom.xml`, `build.gradle`, `build.gradle.kts`), load [`modules/java/foundation.md`](modules/java/foundation.md); confirm the target is Java rather than Kotlin-only or another JVM language. Add only the affected modules:
   - [`modules/java/web.md`](modules/java/web.md) for Spring MVC, Servlet, Jakarta REST, API, auth, or HTTP work.
   - [`modules/java/persistence.md`](modules/java/persistence.md) for JPA/Hibernate, JDBC, SQL, migrations, or transactions.
   - [`modules/java/testing-ci.md`](modules/java/testing-ci.md) for tests, builds, dependencies, images, or pipelines.
   - [`modules/java/containers.md`](modules/java/containers.md) for embedded or external Tomcat, Jetty, Undertow, or a Jakarta EE server.
   - [`modules/api-contracts.md`](modules/api-contracts.md) for REST/SOAP contract changes.
8a. For PHP source or a PHP `composer.json`, load [`modules/php/foundation.md`](modules/php/foundation.md); confirm the affected component is PHP in a mixed repository. Add only the affected modules:
   - [`modules/php/web.md`](modules/php/web.md) for HTTP, API, templates, authentication, sessions, or uploads.
   - [`modules/php/persistence.md`](modules/php/persistence.md) for PDO, ORM, SQL, migrations, or transactions.
   - [`modules/php/testing-ci.md`](modules/php/testing-ci.md) for tests, Composer, builds, images, or pipelines.
   - [`modules/api-contracts.md`](modules/api-contracts.md) for REST/SOAP contract changes.
9. When the change consumes or provides a shared capability, canonical register, public service, or integration adapter, also load [`../crow-application-architecture/modules/platform-alignment.md`](../crow-application-architecture/modules/platform-alignment.md).
10. When the change crosses an identity, device, resource, transaction, privileged, workload, network, API, external-decision, or service trust boundary, also load [`../crow-application-architecture/modules/zero-trust.md`](../crow-application-architecture/modules/zero-trust.md).
11. For changes to decisions affecting people, information stores or derived copies, or cross-channel service flows, load the applicable sections of [`../crow-application-architecture/modules/service-responsibilities.md`](../crow-application-architecture/modules/service-responsibilities.md).
12. For error handling, logging/telemetry, user-visible errors, outbound calls, or incident diagnosis, load [`modules/application-diagnostics.md`](modules/application-diagnostics.md) plus the matching companion: [`modules/dotnet/diagnostics.md`](modules/dotnet/diagnostics.md) for .NET, [`modules/java/diagnostics.md`](modules/java/diagnostics.md) for Java, or [`modules/php/diagnostics.md`](modules/php/diagnostics.md) for PHP (the generic module remains the full baseline). Security-event auditing stays in `../crow-security-review/modules/security-logging-and-audit.md`.
12a. For state transitions, balances/quotas, tenant-scoped mutations, concurrent or retried operations, distributed effects, or privileged tool calls, load [`modules/stateful-operations.md`](modules/stateful-operations.md) and its linked invariant domains.
13. Add future technologies as sibling folders under `modules/` and update this router. Never load unrelated technology modules.
14. For release/deployment pipeline authoring, artifact promotion or reviewed
    migration orchestration, use [Continuous Delivery](../crow-continuous-delivery/SKILL.md).
    Keep application and migration implementation with their existing owners;
    no application, pipeline or database execution is implied by that route.

## Implementation loop

1. Read the affected behavior, tests, configuration, and composition root before editing.
2. Apply the minimal-change decision ladder; record a `crow-debt:` marker when a deliberate ceiling is accepted.
3. For a bug or shared behavior change, complete bounded impact analysis and verify callers, contracts, and tests before editing.
4. Reuse existing abstractions and conventions; add a new abstraction only when it owns policy or isolates a real boundary.
5. Implement validation, authorization, failure behavior, cancellation, telemetry, and secure configuration with the feature.
6. For a routed Zero Trust boundary, enforce the decision at the resource/action boundary, use the smallest scope and lifetime, and define expiry, revocation, exception, and dependency-failure behavior.
7. Add or update the smallest sufficient focused check for non-trivial logic, plus broader tests when a real boundary or risk requires them.
8. For text-bearing changes, test representative Indigenous-language and multilingual values across the complete affected round trip.
9. Run the repository's existing formatter/linter first, then the smallest relevant tests, then build/package checks.
10. Run the repository's established security and quality scans. Do not weaken gates to make the change pass.
11. When service responsibilities are routed, test the affected decision challenge and correction path, derived-copy freshness and propagation, or cross-channel resume behavior as applicable. Do not claim an approval or assisted path that the service owner has not confirmed.
12. After checks, load [`crow-code-review`](../crow-code-review/SKILL.md)
    and its common review method for a read-only self-review of this
    implementation's local diff, including in-scope untracked files. Do not
    load a hosted-provider module unless reviewing a hosted change. Fix
    verified, actionable findings, rerun affected checks, and review the
    fixes before reporting completion. Disclose material coverage gaps rather
    than claiming the change was fully reviewed.

For routed platform boundaries, confirm shared-service reuse before adding a
new capability; identify the contract owner and version/compatibility policy;
request only the minimum disclosed data for the stated subject and purpose;
propagate timeout, retry, idempotency, cancellation, and retry-exhaustion
behavior; define a safe, visible fallback; and plan migration and rollback.

## Security integration

Load the relevant `../crow-security-review/modules/` files before implementing the affected surface:

- endpoint or permission change: `auth-and-access-control.md`;
- ASP.NET Core, Java, or PHP web bootstrap/configuration: `framework-security-config.md`;
- Java servlet or Jakarta EE container deployment: `java-containers.md`;
- PHP runtime, Composer, or web deployment configuration: `php-runtime.md`;
- API, cookie, token, CORS, antiforgery, or rate limit: `api-and-session-security.md`;
- SQL, file, process, redirect, or outbound URL: `data-flow-sinks.md`;
- secrets or deployment configuration: `secrets-and-credentials.md`;
- crypto, keys, certificates, or TLS: `crypto-and-transport.md`;
- external deserialization, webhooks, or artifact integrity: `deserialization-and-integrity.md`;
- SPA/client work: `frontend-spa-security.md`.

Apply these as definition-of-done criteria. Run a security review after implementation as verification, not as the first time security is considered.
