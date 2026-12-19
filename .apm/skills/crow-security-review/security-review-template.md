---
document_type: security-review
assessment_date: YYYY-MM-DD
report_scope: "{{REPORT_SCOPE}}"
service_name: "{{SERVICE_NAME}}"
service_path: "{{SERVICE_PATH}}"
application: "{{APPLICATION_NAME}}"
application_acronym: "{{APPLICATION_ACRONYM}}"
source_revision: "{{GIT_COMMIT_SHA}}"
overall_risk: CRITICAL | HIGH | MODERATE | LOW | SECURE
total_findings: 0
critical_count: 0
high_count: 0
medium_count: 0
low_count: 0
informational_count: 0
confirmed_count: 0
probable_count: 0
finding_chain_count: 0
unresolved_validation_count: 0
component_priority_model: crow-v1
architecture_handoff: "NOT_FOUND"
architecture_handoff_status: NOT_FOUND | VALID_FRESH | VALID_STALE | INVALID
synthesis_artifact: "{{SYNTHESIS_ARTIFACT_PATH}}"
owasp_categories: []
cwe_ids: []
asvs_requirements: []
mitre_techniques: []
sonarqube_quality_gate: NOT_RUN
coverage_baseline_gaps: 0
coverage_assessed: null
coverage_total: null
tech_stack: []
---

# Application Security & Dependency Review: {{APPLICATION_ACRONYM}} - {{APPLICATION_NAME}}

This document provides a detailed security posture, framework version audit, dependency vulnerability review, and static analysis scan summary for **{{APPLICATION_NAME}} ({{APPLICATION_ACRONYM}})**.

The assessment is bounded to the stated source revision, reviewed surfaces,
and available deployment evidence. `SECURE` means no active unmitigated
vulnerability was evidenced within that scope, not a guarantee of no bugs.
Entry-point coverage does not measure every state, exceptional path, external
deployment setting, or upstream runtime source.

---

## Revision History

| Version | Date | Author | Changes |
| :--- | :--- | :--- | :--- |
| `1.0` | `YYYY-MM-DD` | `Security Review Agent` | `Initial generation` |

---

## 1. Framework & Runtime Currency Audit

This section documents all core language runtimes, web/application frameworks, and major runtime dependencies along with their exact versions and support / End-of-Life (EOL) status (e.g., Java, .NET, PHP, Python, Node.js, Go, Spring, ASP.NET Core, Express, Laravel).

Identify each version's source as declared, resolved, local, or deployment
evidence. Record runtime/server/extension advisory and vendor-backport
applicability; missing deployed patch evidence remains `Unknown`.

| Technology Category | Tech Stack Item | Version | Support / EOL Status |
| :--- | :--- | :--- | :--- |
| **Runtime Language** | | | |
| **Web/Application Framework** | | | |
| **Database Driver / ORM** | | | | |
| **Database Engine** | | | |
| **Web/App Server** | | | |
| **Identity Provider** | | | |
| **Message Broker** | | | |
| **Container Runtime** | | | |
| **Orchestration Platform** | | | |

---

## 2. Third-Party Dependency & License Inventory

This section captures third-party library dependencies parsed from lock files, including license compliance details.

| Dependency Name | Installed Version | Latest Version | License | Direct / Transitive | License Risk |
| :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | `Direct / Transitive` | `Compliant / Flagged / Unknown` |

*Source: Generated from lock files (`package-lock.json`, `packages.lock.json`, `go.sum`, `requirements.txt`, `pom.xml`, `build.gradle`, `libman.json`, `*.csproj`, etc.)*

### Deprecation & Maintenance Signals

Record explicitly deprecated libraries and those whose most recent published
release was at least one year before the check date, even when no newer version
is available. A release gap indicates potential abandonment, not a confirmed
vulnerability. Note any evidence of ongoing maintenance or a stable mature
library when assessing risk. List unverified statuses as `Unknown` rather than
assuming maintenance; if none were found, state the check coverage and sources.

| Library | Status (`Deprecated / Potentially abandoned / Unknown`) | Last Release Date | Check Date | Registry / Maintainer Evidence | Risk / Next Step |
| :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | |

---

## 3. Known CVE & Vulnerability Assessment

This section lists known vulnerabilities (CVEs) identified across runtimes,
servers, extensions, direct/transitive dependencies, and container base images.
Each CVE MUST satisfy the review foundations' provenance rules. Distinguish
verified advisory/version evidence from deployment/path applicability; use
`Unknown` when applicability or remediation cannot be verified and name the
missing evidence. Advisory publication alone does not establish exposure.

| CVE ID | Affected Component | Vulnerable Version | Severity | Fixed Version | Provenance | Remediation Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| | | | `Critical / High / Medium / Low / Informational` | | `[SonarQube] / [NVD-verified] / [Advisory-verified: <source>] / [AI-estimated]` | `Open / Patched / Mitigated / Unknown / Ignored` |

---

## 4. SonarQube / SonarCloud Code Analysis & Quality Gate Summary

This section summarizes static application security testing (SAST) and code quality scan results retrieved via SonarQube / SonarCloud integration.

### 4.1 Quality Gate Status
* **Quality Gate Overall:** `[PASSED / FAILED / NOT RUN]`
* **Project Key / Branch:** `[projectKey] / [branch]`
* **Scan Date:** `YYYY-MM-DD`

### 4.2 Security & Quality Metrics

| Metric Category | Count / Rating | Key Findings Summary |
| :--- | :--- | :--- |
| **Security Vulnerabilities** | `[Count] (Rating: A-F)` | |
| **Security Hotspots** | `[To Review / Acknowledged]` | |
| **Code Smells** | `[Count]` | |
| **Bugs** | `[Count]` | |
| **Code Coverage** | `[%]` | |
| **Duplicated Lines** | `[%]` | |

### 4.3 High Priority Security Issues / Hotspots

| Issue / Hotspot Key | Type | Severity | File Location | Status / Rule |
| :--- | :--- | :--- | :--- | :--- |
| | `VULNERABILITY / HOTSPOT / BUG` | `BLOCKER / CRITICAL / MAJOR` | | |

---

## 5. Security Posture & Safeguards

This section evaluates key security controls, hardcoded secret checks, and cryptographic implementations across the repository.

Summarize sourced historical primitives, falsifiable hypotheses and their
evidence/defenses, and bounded structural-variant checks in the existing
findings or coverage notes. Refuted and unresolved theories are not finding
counts. State historical-source and search limits rather than implying all
bug classes were investigated.

| Security Domain | Findings / Controls | Compliance Rating |
| :--- | :--- | :--- |
| **Hardcoded Secrets Scan** | *Search for credentials, private keys, tokens in code* | `Pass / Flagged` |
| **Authentication & Token Handling** | *Token generation RNG, secret transience, timing defenses* | `Pass / Needs Review` |
| **Input Validation & Sanitization** | *SQL injection, XSS, SSRF protection patterns* | `Pass / Needs Review` |
| **Cryptography & Hashing** | *Algorithms used (SHA-256, bcrypt, AES-GCM, etc.)* | `Pass / Needs Review` |
| **Audit & Logging Hygiene** | *Structured [AUDIT] events, PII redaction* | `Pass / Needs Review` |

### 5.1 Zero Trust and resource-protection controls (conditional)

Complete this section when the application has a meaningful identity, device,
resource, transaction, privileged, workload, network, API, external-decision, or cross-service
trust boundary. Use `N/A` with a reason when it does not apply, and `Unknown`
when evidence is unavailable.

| Control | Status | Evidence / scope |
| :--- | :--- | :--- |
| Protected resources and access paths are inventoried | `Pass / Flagged / Unknown / N/A` | |
| Authorization is enforced for the requested resource and action, not only at sign-in | `Pass / Flagged / Unknown / N/A` | |
| Access scope, duration, workload identity, and least privilege are explicit | `Pass / Flagged / Unknown / N/A` | |
| Expiry, revocation, rotation, and replay handling are defined and tested | `Pass / Flagged / Unknown / N/A` | |
| Exceptions are time-bound, attributable, approved, and reviewable | `Pass / Flagged / Unknown / N/A` | |
| Dependency failure degrades safely without silent privilege expansion | `Pass / Flagged / Unknown / N/A` | |
| Telemetry is privacy-preserving and sufficient to reconstruct access decisions | `Pass / Flagged / Unknown / N/A` | |

### 5.2 Platform, data minimization, and proof controls (conditional)

Complete this section when the application uses a shared/canonical data
source, external decision service, or digital proof. Use `N/A` with a reason
when it does not apply, and `Unknown` when evidence is unavailable.

| Control | Status | Evidence / scope |
| :--- | :--- | :--- |
| Data requests and responses are minimized to the stated purpose | `Pass / Flagged / Unknown / N/A` | |
| Subject, tenant, audience, and purpose scope are enforced by the provider | `Pass / Flagged / Unknown / N/A` | |
| Pairwise identifiers prevent unnecessary cross-party correlation | `Pass / Flagged / Unknown / N/A` | |
| Proof audience, expiry, revocation, replay resistance, and minimal disclosure are verified | `Pass / Flagged / Unknown / N/A` | |
| Assurance level and any identity downgrade/fallback are safe and re-authorized | `Pass / Flagged / Unknown / N/A` | |
| Observable decisions retain privacy-preserving audit context and provenance | `Pass / Flagged / Unknown / N/A` | |

### 5.3 Stateful operation evidence (conditional)

Complete when state transitions, balances, tenancy, retries, distributed
effects, database policies, privileged tools, or shared/worker state surviving
failed initialization or cleanup are in scope. Use the domain
IDs from `crow-application-architecture/modules/stateful-invariants.md`.
List reviewed and unreviewed entry points. `NON LIQUET` and `REFUTED` are
coverage/verification results, not vulnerability findings or `SEC-NNN` IDs.
Do not treat a missing policy document or a scanner hit as a confirmed defect.

| Domain ID | Sourced invariant / assumption | Entry points reviewed / not reviewed | Result (`CONFIRMED / SUSPECTED / NON LIQUET / REFUTED / N/A`) | Evidence / defense (`path:line`) | Required verification / telemetry | Finding ID (only if reported) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | | |

---

## 6. OWASP Top 10 (2025) Analysis

Analyze each OWASP Top 10 category against the codebase and record findings.

### A01:2025 — Broken Access Control
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Missing or bypassable authorization checks | `Pass / Flagged / N/A` | |
| Insecure direct object references (IDOR) | `Pass / Flagged / N/A` | |
| Path traversal vulnerabilities | `Pass / Flagged / N/A` | |
| Missing function-level access control | `Pass / Flagged / N/A` | |
| CORS misconfigurations | `Pass / Flagged / N/A` | |
| Privilege escalation vectors (horizontal/vertical) | `Pass / Flagged / N/A` | |
| Server-Side Request Forgery (SSRF) | `Pass / Flagged / N/A` | |
| DNS rebinding / webhook exposure | `Pass / Flagged / N/A` | |

### A02:2025 — Security Misconfiguration
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Default credentials or configurations | `Pass / Flagged / N/A` | |
| Verbose error messages exposing internals | `Pass / Flagged / N/A` | |
| Unnecessary features enabled | `Pass / Flagged / N/A` | |
| Missing security headers | `Pass / Flagged / N/A` | |
| Open cloud storage buckets | `Pass / Flagged / N/A` | |
| Debug modes in production | `Pass / Flagged / N/A` | |

### A03:2025 — Software Supply Chain Failures
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Known vulnerable dependencies | `Pass / Flagged / N/A` | |
| Outdated frameworks and libraries | `Pass / Flagged / N/A` | |
| Unsupported / end-of-life components | `Pass / Flagged / N/A` | |
| Missing dependency lockfiles | `Pass / Flagged / N/A` | |
| Dependency confusion risks | `Pass / Flagged / N/A` | |
| Typosquatting indicators in package names | `Pass / Flagged / N/A` | |
| Compromised or unsigned build tools / CI/CD components | `Pass / Flagged / N/A` | |
| Absence of SBOM | `Pass / Flagged / N/A` | |

### A04:2025 — Cryptographic Failures
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Weak algorithms (MD5, SHA1, DES, RC4) | `Pass / Flagged / N/A` | |
| Hardcoded cryptographic keys | `Pass / Flagged / N/A` | |
| Insufficient key lengths | `Pass / Flagged / N/A` | |
| Insecure random number generation | `Pass / Flagged / N/A` | |
| Missing TLS/SSL enforcement | `Pass / Flagged / N/A` | |
| Plaintext transmission of sensitive data | `Pass / Flagged / N/A` | |

### A05:2025 — Injection
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| SQL injection | `Pass / Flagged / N/A` | |
| NoSQL injection | `Pass / Flagged / N/A` | |
| Command injection | `Pass / Flagged / N/A` | |
| LDAP / XPath / Template injection | `Pass / Flagged / N/A` | |
| Expression language / ORM injection | `Pass / Flagged / N/A` | |

### A06:2025 — Insecure Design
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Missing security design patterns | `Pass / Flagged / N/A` | |
| Lack of threat modeling evidence | `Pass / Flagged / N/A` | |
| Insecure business logic flows | `Pass / Flagged / N/A` | |
| Missing rate limiting or throttling | `Pass / Flagged / N/A` | |

### A07:2025 — Authentication Failures
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Weak password policies | `Pass / Flagged / N/A` | |
| Missing multi-factor authentication | `Pass / Flagged / N/A` | |
| Session fixation / insecure session management | `Pass / Flagged / N/A` | |
| Credential stuffing / account enumeration | `Pass / Flagged / N/A` | |
| JWT implementation flaws | `Pass / Flagged / N/A` | |

### A08:2025 — Software or Data Integrity Failures
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Insecure deserialization | `Pass / Flagged / N/A` | |
| Missing code signing verification | `Pass / Flagged / N/A` | |
| CI/CD pipeline injection risks | `Pass / Flagged / N/A` | |
| Trust on first use (TOFU) issues | `Pass / Flagged / N/A` | |

### A09:2025 — Security Logging & Alerting Failures
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Missing security event logging | `Pass / Flagged / N/A` | |
| Insufficient log detail for forensics | `Pass / Flagged / N/A` | |
| Logs containing sensitive data | `Pass / Flagged / N/A` | |
| No log integrity protection | `Pass / Flagged / N/A` | |
| Logging with no corresponding alerting | `Pass / Flagged / N/A` | |

### A10:2025 — Mishandling of Exceptional Conditions
| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Exception handlers exposing stack traces | `Pass / Flagged / N/A` | |
| Failing open on errors (granting access on exception) | `Pass / Flagged / N/A` | |
| DoS through unhandled exceptions in critical paths | `Pass / Flagged / N/A` | |
| Swallowed exceptions masking security-relevant failures | `Pass / Flagged / N/A` | |

### OWASP Top 10 for LLM Applications
*Complete this section when the application invokes an LLM/agent, performs retrieval or embeddings, exposes model-selected tools, renders model output, or ingests documents into a model context.*

| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| LLM01 direct prompt injection | `Pass / Flagged / N/A` | |
| LLM01 indirect or stored/second-order prompt injection | `Pass / Flagged / N/A` | |
| LLM02 sensitive information disclosure through prompts, logs, retrieval, or output | `Pass / Flagged / N/A` | |
| LLM05 model output reaches HTML, Markdown, SQL, shell, files, URLs, or tools without destination-specific validation | `Pass / Flagged / N/A` | |
| LLM06 model/agent has excessive permissions, unbounded tools, or missing confirmation | `Pass / Flagged / N/A` | |
| LLM08 vector/embedding retrieval lacks authorization, tenant isolation, provenance, or poisoning controls | `Pass / Flagged / N/A` | |
| LLM10 token, iteration, tool, document-size, or cost consumption is unbounded | `Pass / Flagged / N/A` | |
| CWE-1427 untrusted input is improperly neutralized before LLM prompting | `Pass / Flagged / N/A` | |

### Markdown and Documentation Security

| Check Item | Status | Details / Evidence |
| :--- | :--- | :--- |
| Tracked Markdown family files and consuming pipelines were inventoried | `Pass / Flagged / N/A` | |
| Untrusted Markdown cannot pass raw HTML/MDX/script content to an active renderer | `Pass / Flagged / N/A` | |
| Links, images, embeds, includes, and previews restrict dangerous schemes and SSRF-capable remote fetches | `Pass / Flagged / N/A` | |
| YAML/frontmatter uses safe parsing and cannot execute template directives or unsafe object construction | `Pass / Flagged / N/A` | |
| Invisible/bidirectional Unicode, hidden comments, and encoded directive-like content are reviewed where agents ingest Markdown | `Pass / Flagged / N/A` | |
| Markdown/report fields are encoded for downstream HTML, terminal, issue, CI, and prompt contexts | `Pass / Flagged / N/A` | |

---

## 7. Secure Coding Practices Review

### Input Validation & Output Encoding
| Practice | Status | Details / Evidence |
| :--- | :--- | :--- |
| All inputs validated at trust boundaries | `Pass / Flagged / N/A` | |
| Allowlists preferred over denylists | `Pass / Flagged / N/A` | |
| Type, length, format, and range validation | `Pass / Flagged / N/A` | |
| Context-aware output encoding (HTML, JS, URL, SQL) | `Pass / Flagged / N/A` | |

### Cryptography Implementation
| Practice | Status | Details / Evidence |
| :--- | :--- | :--- |
| Industry-standard algorithms (AES-256, RSA-2048+, ECDSA) | `Pass / Flagged / N/A` | |
| Secure key storage (HSM, KMS, vault) | `Pass / Flagged / N/A` | |
| Correct IV/nonce usage | `Pass / Flagged / N/A` | |
| Authenticated encryption (GCM, Poly1305) | `Pass / Flagged / N/A` | |

### Secrets Management
| Practice | Status | Details / Evidence |
| :--- | :--- | :--- |
| No hardcoded secrets in source code | `Pass / Flagged / N/A` | |
| Environment variable or vault usage for secrets | `Pass / Flagged / N/A` | |
| Secrets rotation mechanisms | `Pass / Flagged / N/A` | |
| Secret detection in logs | `Pass / Flagged / N/A` | |

### Session Handling & API Security
| Practice | Status | Details / Evidence |
| :--- | :--- | :--- |
| Secure session ID generation & timeout | `Pass / Flagged / N/A` | |
| Session invalidation on logout | `Pass / Flagged / N/A` | |
| Secure cookie attributes (HttpOnly, Secure, SameSite) | `Pass / Flagged / N/A` | |
| Authentication on all API endpoints | `Pass / Flagged / N/A` | |
| Rate limiting on API endpoints | `Pass / Flagged / N/A` | |

---

## 8. Architecture Security Assessment

### Trust Boundary Analysis
*Identify all trust boundaries, map data flows across boundaries, and document trust assumptions.*

| Trust Boundary | Data Flow | Validation | Risk Level |
| :--- | :--- | :--- | :--- |
| | | `Validated / Missing / Partial` | `High / Medium / Low` |

### Attack Surface Assessment
Include early parsers/decompression, binders, lifecycle callbacks, decoder
wrappers, and later consumers of shared state. Summarize search scope,
selection criteria, contradictory evidence, and unavailable surfaces without
copying private queries or provider responses into a public report.

| Surface | Exposed | Auth Required | Risk Level |
| :--- | :--- | :--- | :--- |
| *Public endpoints* | | `Yes / No / Partial` | |
| *Exposed services/ports* | | | |
| *Third-party integrations* | | | |

### Privilege Escalation Analysis
| Boundary / Role | Elevation Path | Risk | Mitigation |
| :--- | :--- | :--- | :--- |
| | | `High / Medium / Low` | |

### Data Flow Security
| Data Category | Encryption in Transit | Encryption at Rest | Retention | Sanitization |
| :--- | :--- | :--- | :--- | :--- |
| | `Yes / No` | `Yes / No` | | `Yes / No` |

---

## 9. Supply Chain Security

### Dependency Analysis & Lockfile Security
| Check | Status | Details |
| :--- | :--- | :--- |
| Lockfile present and up-to-date | `Pass / Flagged / N/A` | |
| Lockfile integrity verified | `Pass / Flagged / N/A` | |
| Dependency tree reviewed for anomalies | `Pass / Flagged / N/A` | |
| No dependency confusion risks | `Pass / Flagged / N/A` | |
| Private package namespacing correct | `Pass / Flagged / N/A` | |

### Third-Party Component Risks
| Component | Provenance | Maintained | Security Track Record | Risk |
| :--- | :--- | :--- | :--- | :--- |
| | `Verified / Unknown` | `Active / Abandoned` | `Good / Mixed / Poor` | |

---

## 10. DevSecOps Configuration Review

### Security Headers
| Header | Status | Details |
| :--- | :--- | :--- |
| Content-Security-Policy | `Present / Missing / Partial` | |
| X-Content-Type-Options | `Present / Missing` | |
| X-Frame-Options | `Present / Missing` | |
| Strict-Transport-Security | `Present / Missing` | |
| Referrer-Policy | `Present / Missing` | |
| Permissions-Policy | `Present / Missing` | |

### CORS & Rate Limiting
| Control | Status | Details |
| :--- | :--- | :--- |
| CORS origin allowlist | `Configured / Missing / Permissive` | |
| Rate limiting (per-endpoint) | `Configured / Missing / Partial` | |
| Rate limiting (per-user / global) | `Configured / Missing / Partial` | |

### Docker / Container Security
| Check | Status | Details |
| :--- | :--- | :--- |
| Minimal base image | `Pass / Flagged / N/A` | |
| Multi-stage build | `Pass / Flagged / N/A` | |
| Non-root user execution | `Pass / Flagged / N/A` | |
| No secrets in build layers | `Pass / Flagged / N/A` | |
| Image scanning enabled | `Pass / Flagged / N/A` | |

### CI/CD Pipeline Security
| Check | Status | Details |
| :--- | :--- | :--- |
| Pipeline authentication | `Pass / Flagged / N/A` | |
| Secret injection security | `Pass / Flagged / N/A` | |
| Build environment isolation | `Pass / Flagged / N/A` | |
| Artifact signing | `Pass / Flagged / N/A` | |
| Deployment approval workflows | `Pass / Flagged / N/A` | |

---

## 11. Advanced Security Frameworks

### OWASP ASVS & CWE Top 25 Mapping
*Map findings to specific ASVS v4.0.3 requirements and CWE/SANS Top 25 entries.*

| Finding ID | ASVS Requirement | CWE ID | MITRE ATT&CK Technique | Status |
| :--- | :--- | :--- | :--- | :--- |
| | e.g. `V2.1.1` | e.g. `CWE-89` | e.g. `T1190` | `Open / Mitigated` |

### STRIDE Threat Model Summary
Ratings are qualitative exposure assessments, not finding severity, CVSS, or
likelihood. Use `Unknown` when evidence is insufficient; do not substitute
`Low`. Use `N/A` only when a category does not apply and explain why. Each row
must match the structured `stride` array in
`security-review-synthesis.json`.

| Component | Spoofing | Tampering | Repudiation | Information Disclosure | Denial of Service | Elevation of Privilege | Evidence IDs | Rationale |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | | | | |

*Legend:* 🔴 High Risk | 🟡 Medium Risk | 🟢 Low Risk

---

## 12. Security Finding Synthesis & Assurance

### Architecture handoff

| Handoff path | Validation | Source revision match | Facts consumed | Unknowns requiring verification |
| :--- | :--- | :--- | :--- | :--- |
| | `Not found / Valid / Invalid` | `Fresh / Stale / Unknown` | | |

Consume only normalized security facts and workflows from a valid handoff.
Stale, inferred, or unknown facts remain discovery hints and cannot establish a
finding without current source evidence.

### Security control assurance

| Control / Finding | Enforcement Point | Unit Test | Integration Test | Negative Case | CI Gate | Assurance Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | | `Verified / Gap / Unknown / N/A` |

Credit a test only when its act invokes the production control (or its real
host entry point) and its assertions observe the effects; copied control logic
is not evidence. Consider other tests before marking a gap; cite both locations
for any gap.
Direct controller or handler construction does not verify middleware, filters,
routing, authentication schemes, authorization policies, or anti-forgery
enforcement. Link actionable test gaps to the `crow-testing` workflow.

### Cross-cutting themes

| Theme ID | Systemic Theme | Source Findings | Domains / Layers | Root Control or Workflow | Confidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | `High / Medium / Low` |

Themes require an evidenced shared cause or control. Shared tags, files,
severity, or keywords alone are not a theme.

### Evidence-backed attack paths

| Chain ID | Attack Path | Source Findings | Preconditions | Risk | Confidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| | | | Include `Verified / Inferred / Unknown` status | | `High / Medium / Low` |

For each chain, document its ordered steps and evidence-backed edges below the
table. Chain risk does not change source-finding severity. Qualify any chain
that depends on an unknown deployment or external-system precondition.

### Component remediation priority

The `crow-v1` score is an uncapped remediation-ordering aid, not a vulnerability
severity or overall-risk rating:

`round(sum(severity weight x confidence weight) x domain breadth x exposure, 1)`

| Rank | Component | Exposure | Active Findings | Domains | Base | Breadth | Exposure Factor | Priority Score |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| | | `External / CrossService / Internal` | | | | | | |

Severity weights: Critical 16, High 8, Medium 4, Low 1, Informational 0.
Confidence weights: Confirmed 1.0, Probable 0.5, Informational 0. Chains are
excluded to prevent double counting.

### Validation adjudication

| Finding ID | Validation Disposition | Difference Found | Resolution | Effective Severity / Scope | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| | `Confirmed / PartiallyConfirmed / Disputed / Rejected / Unknown` | | `Accepted / Adjusted / Removed` | | |

The final report must contain no pending adjudication. Apply accepted
corrections to findings, counts, themes, chains, and priorities before
finalization.

---

## 13. Vulnerability Findings Detail

*For each finding, document using the structure below. Repeat for each finding.*

### [SEVERITY: Critical | High | Medium | Low | Informational] Finding Title
- **Finding ID:** `SEC-NNN`
- **Classification:** `Confirmed / Probable / Informational`
- **Invariant domain and source (when applicable):** `Domain ID; business rule, contract, schema, or test reference`
- **Failure point / unverified prerequisite (when applicable):** `path:line; labeled assumption and verification step`
- **Location:** `path/to/file.ext:line_number`
- **OWASP Category:** `AXX:2025 — Category Name`
- **CWE:** `CWE-XXX`
- **CVSS Score:** `X.X`
- **CVE (if applicable):** `CVE-YYYY-NNNNN` `[SonarQube] / [NVD-verified] / [Advisory-verified: <source>] / [AI-estimated]`

#### Description
*Clear description of the vulnerability.*

#### Affected Code
```
[code snippet showing the vulnerability]
```

#### Exploit Scenario
*Step-by-step scenario showing how an attacker could exploit this.*

#### Remediation
*Specific steps to fix the vulnerability.*

#### Fixed Code Example
```
[code snippet showing the secure implementation]
```

---

## 14. Action Items & Security Remediation Roadmap

Prioritized list of security actions required to improve the posture of the application.

| Priority | Issue / Finding | Recommended Action | Target Date | Owner |
| :--- | :--- | :--- | :--- | :--- |
| `P1 - Critical` | | | | |
| `P2 - High` | | | | |
| `P3 - Medium` | | | | |
