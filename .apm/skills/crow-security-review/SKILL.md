---
name: crow-security-review
description: 'Provides shared evidence standards, framework/dependency audits, manual security analysis, and scoped remediation guidance, with conditionally loaded detection modules. Use with the Crow Security & Dependency Review Agent or Crow Security Remediation Agent.'
---

# Security Review and Remediation Guidance

This skill bundles shared evidence, audit, analysis, remediation, and detection
guidance for the **Crow Security & Dependency Review Agent** and **Crow Security
Remediation Agent**. Manual inspection covers architectural issues,
authorization logic, framework misconfigurations, and cross-file data flows
that automated scans may miss.

Before external resource discovery, load
[`../crow-project-context/SKILL.md`](../crow-project-context/SKILL.md) and read
the target repository's `crow.config`. Use its provider references to find
pipelines, work items, related repositories, and documentation. When a user
supplies a resource URL, update the manifest only with a verified public
descriptor or symbolic reference; never write an internal URL or secret.

Load [`modules/security-issue-publishing.md`](modules/security-issue-publishing.md)
when offering to publish validated findings to GHAS or a ticketing system, or
when the remediation agent is sourcing work from security tickets. It owns the
canonical SARIF format, destination/config discovery, consent, deduplication,
labeling, and ticket lifecycle contract.

## When to use this skill

Load the relevant module(s) below when performing a manual security review or remediating a finding, based on the target repository's tech stack and the vulnerability class in question. Each module documents concrete per-framework patterns (Spring, ASP.NET, Django, Express, Laravel, Rails, FastAPI, React, Vue, Angular, Svelte, etc.).

## Context-efficient loading

- Before assessing or remediating a finding, read
  [`modules/review-foundations.md`](modules/review-foundations.md). It owns
  evidence, false-positive, CVE provenance, severity, and analysis-limit rules.
- For security-review version/dependency inventory, read
  [`modules/dependency-audit.md`](modules/dependency-audit.md). It is audit
  guidance, not permission to upgrade.
- For a full service security review, read
  [`modules/target-informed-review.md`](modules/target-informed-review.md)
  before [`modules/analysis-passes.md`](modules/analysis-passes.md), on every
  technology stack. Select only applicable detection modules. For a focused
  security review or verified vulnerability fix, apply the target-informed
  method only to the finding and its bounded paths, not the full catalogue.
- For security-remediation queues, read
  [`modules/remediation-guidance.md`](modules/remediation-guidance.md) and use
  only its active-queue guidance. Update-only compatibility scopes use
  `crow-framework-updates` or `crow-dependency-updates` instead, without
  requiring security reports or these remediation modules.
- For stateful fixes, load
  [`stateful operations`](../crow-application-development/modules/stateful-operations.md)
  and its linked test scenarios. For changed exception responses, user-visible
  errors, or application logging, load
  [`application diagnostics`](../crow-application-development/modules/application-diagnostics.md).
  Security-audit events remain owned by `security-logging-and-audit.md`.

## Dependency maintenance signals

When auditing outdated libraries, check registry or maintainer notices for
explicit deprecation and verify the most recent published release date for
each inventoried library, even when the outdated CLI reports no newer version.
Record the evidence source and check date. Flag explicitly deprecated
libraries; flag those with no release for at least one year as potentially
abandoned. A release gap does not prove abandonment or a vulnerability:
consider documented maintenance or a mature/stable library when assessing
risk. Report unverifiable status or dates as `Unknown`, not maintained.

## Bundled modules

Located in `modules/`:

- **`security-review-template.md`** — Security review document structure with YAML frontmatter for machine-readable metadata.
- **`modules/auth-and-access-control.md`** — Authorization gaps, IDOR, privilege escalation per framework.
- **`modules/stateful-logic-review.md`** — Invariant-sourced lifecycle, concurrency, transaction, tenant, replay, distributed-state and privileged-tool review with evidence/refutation rules.
- **`modules/framework-security-config.md`** — Per-framework secure defaults and misconfigurations (CSRF, debug modes, middleware ordering, auto-escaping).
- **`modules/java-containers.md`** — Java web container deployment and configuration checks (Tomcat, Jetty, Undertow, Jakarta EE servers).
- **`modules/php-runtime.md`** — PHP runtime, Composer, front-controller, and upload configuration checks; load for PHP applications.
- **`modules/data-flow-sinks.md`** — Cross-file entry-to-sink tracing protocol for SQL injection, command injection, SSRF, and path traversal.
- **`modules/secrets-and-credentials.md`** — Secrets in infrastructure files (Docker, CI/CD, Kubernetes, Terraform, Helm) that source-code scanners miss.
- **`modules/deserialization-and-integrity.md`** — Insecure deserialization per language, gadget chain reachability, unsigned data acceptance, CI/CD integrity.
- **`modules/crypto-and-transport.md`** — Context-appropriate algorithm assessment, key management lifecycle, TLS configuration, certificate validation.
- **`modules/api-and-session-security.md`** — Rate limiting, CORS, cookie flags, JWT implementation flaws, anti-forgery enforcement, HTTP verb constraints.
- **`modules/security-logging-and-audit.md`** — Security-event lifecycle coverage, authoritative audit points, attribution, correlation, redaction, retention, and alerting boundaries.
- **`modules/security-control-assurance.md`** — Security-control test matrix, real framework-boundary coverage, negative cases, and tracked CI gate enforcement.
- **`modules/finding-synthesis-and-validation.md`** — Independent adjudication, cross-domain themes, evidence-backed attack paths, and deterministic component remediation priority.
- **`modules/target-informed-review.md`** — Cross-stack target/deployment evidence, sourced historical primitives, falsifiable hypotheses, exceptional paths, and bounded structural variants.
- **`modules/stride-threat-model.md`** — Required evidence-backed STRIDE ratings and the machine-readable synthesis/report handoff.
- **`modules/frontend-spa-security.md`** — React, Vue, Angular, Svelte: client-side XSS vectors, auth bypass, secret exposure via public env vars, SSR data leakage, state management security.
- **`modules/llm-prompt-and-markdown-security.md`** — Direct and stored/second-order prompt injection, RAG and tool-calling trust boundaries, insecure model-output handling, excessive agency, and Markdown/frontmatter/rendering risks.
- **`modules/security-issue-publishing.md`** — SARIF-based GHAS and ticket publishing, `crow-security` labeling, destination memory, deduplication, and ticket-driven remediation.

The deterministic publisher input/output converter is
`scripts/ConvertTo-CrowSecurityIssues.ps1`; its tests are
`scripts/ConvertTo-CrowSecurityIssues.Tests.ps1`.
The deterministic synthesis and consistency tools are
`scripts/New-CrowSecuritySynthesis.ps1`,
`scripts/Test-CrowSecurityReviewOutput.ps1`, and
`scripts/Find-CrowSecurityCiGates.ps1`; their tests are
`scripts/New-CrowSecuritySynthesis.Tests.ps1`.
- **`modules/platform-data-and-proofs.md`** — Conditional checks for data minimization, scoped questions, pairwise correlation, digital proofs, assurance-level fallback, and privacy-preserving audit context.
- **`../crow-application-architecture/modules/zero-trust.md`** — Conditional checks for protected resources, explicit access decisions, least privilege, revocation, degradation, exceptions, and evidence-backed outcomes.

## How to use

1. Identify the repository's tech stack, LLM/agent integrations, document ingestion/rendering pipelines, and infrastructure-as-code tooling.
2. Apply the context-efficient loading rules, then read only detection modules
   matching the vulnerability class, framework, or trust boundary under review.
3. Apply the documented detection patterns during manual code inspection, cross-referencing findings with what automated scans already caught to avoid duplicate work.
4. For every security review, read `modules/stride-threat-model.md` and populate
   both the security-review STRIDE table and the synthesis JSON `stride` array.
   The executive report consumes this structured data; a prose-only summary is
   not a substitute.
5. Load `security-logging-and-audit.md` when the application authenticates,
   authorizes, manages credentials/tokens, performs privileged administration,
   or changes sensitive state.
6. Load `security-control-assurance.md` when security controls, test projects,
   or tracked CI/CD pipelines exist.
7. Load `finding-synthesis-and-validation.md` after the domain passes produce
   at least two findings that may share a root control, workflow, resource, or
   attacker path.
8. When a fresh validated `architecture-security-facts.json` exists beside the
   applicable architecture document, consume its facts and workflows before
   rediscovering architecture. Treat stale, inferred, or unknown facts as
   discovery hints and re-verify material claims.
9. When remediating, consult the same module(s) to ensure fixes implement the framework-recommended secure pattern rather than an ad hoc one.
10. Load `stateful-logic-review.md` for state-changing or tenant-scoped workflows, concurrent writers, retried consumers, database policy logic, legacy Forms/PL/SQL, privileged tool actions, or shared/worker state surviving failed initialization or cleanup. Record unreviewed boundaries and unresolved runtime facts; do not treat an unverified hypothesis as a vulnerability.

Load `platform-data-and-proofs.md` only when the repository has a shared or
canonical data flow, an external decision/register dependency, or a digital
proof/assurance boundary. Load `../crow-application-architecture/modules/zero-trust.md`
when the repository has a meaningful identity, device, resource, transaction,
privileged, workload, network, API, external-decision, or cross-service trust
boundary. Apply routed modules to affected paths; do not report undocumented
policy as a confirmed vulnerability.

The `security-review` and `security-remediation` agents load these modules and the bundled `security-review-template.md` from this skill.
