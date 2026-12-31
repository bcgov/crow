# CROW (Continuous Remediation & Optimization Workflows)

CROW is a public package of agents and skills for agentic software
development. It supports brownfield architecture, application development,
Java, .NET, and PHP CI across GitHub Actions, Azure Pipelines, and Jenkins,
continuous delivery pipeline and GitOps authoring,
framework and dependency maintenance, accessible B.C. government UX, analytics
design, testing, security review and remediation, and the project setup needed
to use those capabilities across repositories.

Crow is distributed through the [Agent Package Manager (APM)][APM] and as a
Copilot CLI plugin. Install the full package and use the Getting Started
Agent to choose the capabilities needed for your task.

The [Crow vision and capability governance](GOVERNANCE.md) describes
the principles used to decide which agents and skills belong in Crow.

[APM]: https://github.com/microsoft/apm
[Raven]: https://github.com/bcgov/raven
[codebase-memory-mcp]: https://github.com/bcgov/codebase-memory-mcp

## Install Crow

### 1. Install APM

On Windows:

```powershell
irm https://aka.ms/apm-windows | iex
```

On macOS or Linux:

```bash
curl -sSL https://aka.ms/apm-unix | sh
```

### 2. Install a package

Install the complete Crow package:

```powershell
apm install bcgov/crow#stable --global --target copilot
```

Replace `copilot` with `claude`, `codex`, or `cursor` for another client.
The `--global` option installs into the selected client's user profile rather
than copying Crow into every project.

For an exact, reproducible install of this release, use:

```powershell
apm install bcgov/crow#v1.2.2 --global --target copilot
```

### Updating an installation

Update global APM packages for Copilot to the latest version according to the configured package ref:

```powershell
apm update --global --target copilot
```

For Crow installed from `#stable`, this picks up the latest published stable
release. An exact version tag such as `#v1.2.2` remains pinned to that release;
to follow future releases, install the full package from `#stable` above once.
APM refreshes the resolved commit in the global lockfile; do not edit it
manually.

Existing [Starter Package](collections/starter-package/README.md) and
[Security Remediation](collections/security-remediation/README.md) selectors
are being replaced by compatibility wrappers for the complete package.
While either legacy selector remains, run two native updates:

```powershell
apm update --global --target copilot
```

The first refreshes wrapper metadata; the second resolves the complete package.
Exact tags and archived installs stay pinned and require an explicit version/ref change.

If a previous collection installation failed with a standalone module/script
path error, it is not a valid update baseline. Ask the Raven Setup Agent to
preview replacing its legacy selectors with `bcgov/crow#stable`.

### Direct Copilot CLI plugin

Copilot CLI users can install the complete Crow plugin directly instead of
using APM:

```bash
copilot plugin install bcgov/crow
```

Verify the plugin and its assets with:

```text
copilot plugin list
/agent
/skills list
```

### 3. Get help choosing agents and skills

Start the **[Crow Getting Started Agent](.apm/agents/crow-getting-started.agent.md)**:

- VS Code Copilot: select it in the Agent dropdown.
- Copilot CLI: use `/agent` to select it.
- Claude Code or Cursor: select the `crow-getting-started` skill with `/`.
- Codex: select `$crow-getting-started` or use `/skills`.

Tell it what you want to accomplish. It asks only the missing questions,
explains the relevant agents and skills, and supplies a copyable prompt for
your client. For complex re-platforming, security/remediation, or data-model
changes, it can draft a coordinator prompt with specialist assignments,
dependencies, parallel work, approval checkpoints, and verification.
Getting Started guides the next session; it does not execute the task or
launch agents. See its [client recipes](.apm/skills/crow-getting-started/modules/client-invocation.md)
for discovery and manual fallbacks.

### 4. Set up Raven and code intelligence

After installation, invoke the **[Crow Raven Setup Agent](.apm/agents/crow-raven-setup.agent.md)**
when those capabilities are needed:

```text
/agent Crow Raven Setup Agent
```

The guided setup checks prerequisites, lets you choose Raven capability
groups or [codebase-memory-mcp], pins server versions, verifies attested
release bundles, and generates a Crow-owned MCP fragment. After a separate
preview and approval it can merge the selected servers into Copilot Global's
`mcp-config.json`, also used by VS Code Copilot sessions. VS Code may migrate
old profile entries there; Crow does not write `mcp.json` or `settings.json`.
The merge preserves existing entries and backs up changed files.
For other editors, use the portable configuration only when the editor
supports its schema; otherwise follow its native MCP setup flow. Installation
finishes without service credentials. After separate approval, setup opens
Raven's scoped credential helper in your own terminal, checks each server,
and repairs failed fields without reinstalling. Secrets never enter the
agent conversation. The reviewed catalog targets
[Raven 0.4.0](https://github.com/bcgov/raven/releases/tag/v0.4.0), which includes
the scoped helper. Older incompatible runtimes are explicitly blocked rather
than given unsupported flags.
Windows and macOS use Raven's encrypted stores; Linux uses an approved
environment launcher or secret manager and skips credential entry. Legacy
`.env` files are never read automatically: any native import requires a
separate decision in your terminal, and Crow does not read or delete the file.
Client reconnect and actual tool verification remain separate completion
gates. When
Sonar MCP is already configured (`sonar` in the Raven catalog or
`sonar-mcp`) or selected during setup, it also sets up the local SonarScanner
CLI and .NET/MSBuild scanner when a compatible .NET SDK is available, checks official
stable releases during setup or maintenance, and asks before upgrades.
For .NET integration, Raven requires the MSBuild scanner beside each
versioned CLI through an `msbuild` link; a global .NET tool alone is
insufficient. Setup verifies Raven's actual resolver and both scanner startups without running analysis,
including after CLI promotion or rollback. Without a compatible SDK, CLI-only
setup uses CLI version checks for promotion and rollback, leaves MSBuild
archives/links untouched, and reports MSBuild blocked. Installation, Raven
integration, MCP environment visibility, and full analysis are reported separately.

Setup state is user-local under `~/.crow/raven-setup` by default. Do not
commit it or put Raven credentials in a repository.

Getting Started suggests this setup agent when no Raven MCP servers are
available in the session. Local prompt guidance does not require Raven.

For Copilot users, setup offers once to install an optional user-level hook
for update reminders. If enabled, it checks Crow's stable release and any
bundled Raven or codebase-memory-mcp release recorded by Crow Setup on an agent
prompt at most once every 24 hours. It creates no scheduled task and never
installs updates automatically. **The hook does not track SonarScanner
releases.** Run the Raven Setup Agent directly to check scanner versions when
Sonar MCP is configured or selected during setup.

### 5. Reporting and architecture diagram prerequisite

The [Crow Solution Architecture Agent](.apm/agents/crow-solution-architecture.agent.md)
requires a preinstalled Mermaid CLI (`mmdc`) to render and validate its HTML
diagrams. The [Crow Business Rule Documentation Agent](.apm/agents/crow-business-rule-documentation.agent.md)
also requires it when diagrams are needed:

```powershell
npm install -g @mermaid-js/mermaid-cli
```

Renderers never download packages. If `mmdc` is not on `PATH`, pass
`-MermaidCliPath <path to mmdc>` to the renderer and, for solution architecture,
the output validator.

### 6. Verify the installation

Use the selected client's normal discovery commands:

```text
/agent
/skills list
```

APM selectors control update behavior: `#stable` follows published releases,
while an exact version tag remains fixed. Installing `bcgov/crow` without a
ref follows the default branch and can include unreleased commits. The two
legacy collection addresses remain for update compatibility rather than as
separately curated packages.

### 7. Optional project context

For repository context setup or maintenance, use the
**[Crow Project Context Agent](.apm/agents/crow-project-context.agent.md)**.
It reviews existing `crow.config` and Copilot instructions, or offers to create
them independently with per-file approval. Instructions point to project
context rather than duplicating its settings and resource details. Existing
human-authored instructions receive material best-practice recommendations,
not cosmetic rewrites. Later runs reassess both files against current
repository evidence, relevant Crow guidance, and live client documentation.
This workflow does not install tools, modify client configuration, or run the
application tasks described by those references.

## Agents

- [Crow Continuous Delivery Agent](.apm/agents/crow-continuous-delivery.agent.md) —
  Authors release/deployment pipelines, immutable-artifact promotion,
  verification and recovery for .NET,
  Java and PHP on OpenShift Silver, Gold and Emerald, and .NET on Windows
  VMs. Includes original Helm/Argo/GitHub resources and Azure release YAML.
  Authors gated jobs invoking reviewed migration artifacts; does not activate
  pipelines, deploy, run migrations or guarantee availability.
- [Crow High Availability Design Agent](.apm/agents/crow-high-availability.agent.md) —
  Assesses and designs business-hours application release/update continuity
  against measurable critical-operation criteria. No implementation,
  deployment, DR, host/OS or database-engine patching; no uptime guarantee.
- [Crow Getting Started Agent](.apm/agents/crow-getting-started.agent.md) —
  Interviews developers and teaches task-specific, client-aware prompts,
  including coordinated multi-agent work. Guidance only, not execution.
- [Crow Project Context Agent](.apm/agents/crow-project-context.agent.md) —
  Creates, reviews, and refreshes safe project references and optional
  complementary Copilot instructions with separate approvals.
- [Crow CI Pipeline Agent](.apm/agents/crow-ci-pipelines.agent.md) — Assesses
  and builds Java/.NET/PHP CI across GitHub Actions, Azure Pipelines, and
  Jenkins. Migrates classic builds to Azure YAML, supports retained classic
  releases, and offers CD for classic-release migration and release authoring.
  Also authors Declarative Jenkinsfiles for CI.
- [Crow B.C. Government UX Agent](.apm/agents/crow-bcgov-ux.agent.md)
- [Crow Solution Architecture Agent](.apm/agents/crow-solution-architecture.agent.md)
- [Crow Data Architecture Agent](.apm/agents/crow-data-architecture.agent.md) —
  Documents, designs, and evolves relational and file-storage models, keeping
  descriptions, B.C. classifications, and records schedules with the schema.
- [Crow Analytics Design Agent](.apm/agents/crow-analytics-design.agent.md) —
  Guides analytics requirements, local source analysis, dimensional design,
  and signed-off design handoffs without implementing or deploying a solution.
- [Crow Architecture Review Agent](.apm/agents/crow-architecture-review.agent.md)
- [Crow Legacy Modernization Agent](.apm/agents/crow-legacy-modernization.agent.md) —
  Guides a legacy application through business and process discovery, portable
  baseline tests, approved architecture and implementation, and comparison
  without changing system-facing contracts or the datastore.
- [Crow Security & Dependency Review Agent](.apm/agents/crow-security-review.agent.md)
- [Crow Executive Summary Report Agent](.apm/agents/crow-executive-report.agent.md)
- [Crow Business Rule Documentation Agent](.apm/agents/crow-business-rule-documentation.agent.md)
- [Crow Security Remediation Agent](.apm/agents/crow-security-remediation.agent.md)
- [Crow Framework & Dependency Update Agent](.apm/agents/crow-framework-dependency-update.agent.md)
- [Crow Agent & Skill Authoring Agent](.apm/agents/crow-agent-skill-authoring.agent.md)
- [Crow Agent & Skill Review Agent](.apm/agents/crow-agent-skill-review.agent.md)
- [Crow Code Review Agent](.apm/agents/crow-code-review.agent.md) — Read-only,
  evidence-backed reviews of local diffs and hosted changes in GitHub or
  Azure DevOps, reporting only actionable findings.
- [Crow Simplification Review Agent](.apm/agents/crow-simplification-review.agent.md)
- [Crow Testing Agent](.apm/agents/crow-testing.agent.md)
- [Crow Raven Setup Agent](.apm/agents/crow-raven-setup.agent.md)

## Skills

- [**crow-continuous-delivery**](.apm/skills/crow-continuous-delivery/SKILL.md) —
  Authors GitHub Actions and Azure release pipelines, GitOps promotion and
  gated migration-invocation jobs. Conditional, language-neutral OpenShift
  delivery guidance, Windows/.NET
  prerequisites, and secure database-release orchestration using the
  observed EF, Java or PHP migration mechanism. Public tier guidance is
  evidence-qualified; target access, controls and restricted prerequisites
  require operator confirmation. Static authoring validation is not a
  deployment rehearsal.
- [**crow-high-availability**](.apm/skills/crow-high-availability/SKILL.md) —
  Evidence-first maintenance-continuity assessment, conditional
  hosting guidance, compatibility design, runbooks, verification criteria and
  scoped implementation handoffs. Design approval is separate from
  operational demonstration.
- [**crow-getting-started**](.apm/skills/crow-getting-started/SKILL.md) —
  Focused onboarding, capability selection, and single-agent or coordinated
  task prompts with client-specific invocation guidance.
- [**crow-ci-pipelines**](.apm/skills/crow-ci-pipelines/SKILL.md) —
  Java/.NET/PHP CI assessment, troubleshooting, and authoring with conditional
  [GitHub Actions](.apm/skills/crow-ci-pipelines/modules/github-actions.md),
  [Azure Pipelines](.apm/skills/crow-ci-pipelines/modules/azure-pipelines.md),
  and [Jenkins](.apm/skills/crow-ci-pipelines/modules/jenkins.md) guidance.
  Includes evidence-based optimization, explicit CD release handoff, existing
  automated tests, database-change artifacts, and Sonar placement and
  version discovery.
- [**crow-bcgov-ux**](.apm/skills/crow-bcgov-ux/SKILL.md) — B.C. Design
  System and WCAG 2.2 AA UX guidance, including plain-language interface text.
- [**crow-solution-architecture**](.apm/skills/crow-solution-architecture/SKILL.md) —
  B.C.-aligned solution architecture and stakeholder decisions. Interactive
  sessions can keep dated, context-specific choices in user-local
  `~/.crow/technology-preferences.json` after asking permission for each
  update; preferences never replace project constraints. See the
  [technology preferences guide](.apm/skills/crow-solution-architecture/modules/technology-preferences.md)
  for review, removal, and supported categories.
- [**crow-data-architecture**](.apm/skills/crow-data-architecture/SKILL.md) —
  Existing schema documentation and relational data modelling for Oracle,
  SQL Server, PostgreSQL/PostGIS, and MySQL/MariaDB with Entity Framework,
  JPA/Hibernate, Doctrine, or Eloquent. Covers filesystem, object-store, and
  database LOB designs, in-database metadata, and bcgov/wwwsqldesigner
  `portable-v1` XML, with a model validator and metadata SQL generator.
- [**crow-analytics-design**](.apm/skills/crow-analytics-design/SKILL.md) —
  Analytics requirements interviews, local-first source analysis, dimensional
  design, and user-confirmed handoffs; it does not build or deploy.
- [**crow-application-architecture**](.apm/skills/crow-application-architecture/SKILL.md) —
  Application boundaries, dependencies, platforms, Zero Trust, and stateful
  invariants; technology modules include .NET, Java, and PHP.
- [**crow-application-development**](.apm/skills/crow-application-development/SKILL.md) —
  Production application code, stateful operations, persistence, integrations,
  and CI with .NET, Java, and PHP modules.
- [**crow-architecture-review**](.apm/skills/crow-architecture-review/SKILL.md) —
  Evidence-based architecture documentation.
- [**crow-legacy-modernization**](.apm/skills/crow-legacy-modernization/SKILL.md) —
  Cross-workflow phase gates for equivalent legacy application replacement.
  Available in the full Crow package, not the focused collections.
- [**crow-code-review**](.apm/skills/crow-code-review/SKILL.md) —
  Read-only local and hosted code review, also used after application changes.
- [**crow-business-rules**](.apm/skills/crow-business-rules/SKILL.md) —
  Business-rule extraction, reconciliation, and reporting.
- [**crow-executive-report**](.apm/skills/crow-executive-report/SKILL.md) —
  Executive security and architecture reporting.
- [**crow-project-context**](.apm/skills/crow-project-context/SKILL.md) —
  Safe public project memory and provider references, with explicit setup
  and maintenance of complementary, non-duplicative Copilot instructions.
- [**crow-raven-setup**](.apm/skills/crow-raven-setup/SKILL.md) — Selective
  Raven and codebase-memory-mcp setup and maintenance.
- [**crow-security-review**](.apm/skills/crow-security-review/SKILL.md) —
  Shared finding-evidence standards, manual security analysis passes,
  target-informed historical research and falsifiable cross-stack hypotheses,
  invariant/failure-path and bounded variant review, dependency audits,
  data-flow and PHP runtime guidance, scoped remediation, and issue publication.
- [**crow-framework-updates**](.apm/skills/crow-framework-updates/SKILL.md) —
  Supported runtime, SDK, and primary framework upgrades.
- [**crow-dependency-updates**](.apm/skills/crow-dependency-updates/SKILL.md) —
  Evidence-backed routine updates for libraries, plugins, and development
  tools.
- [**crow-sonar-scan**](.apm/skills/crow-sonar-scan/README.md) — Sonar scan
  execution through the Sonar MCP server.
- [**crow-simplification-review**](.apm/skills/crow-simplification-review/SKILL.md) —
  Opt-in review for unnecessary complexity and tracked Crow debt.
- [**crow-agent-skill-authoring**](.apm/skills/crow-agent-skill-authoring/SKILL.md) —
  Crow asset creation, packaging, and release hygiene.
- [**crow-agent-skill-review**](.apm/skills/crow-agent-skill-review/SKILL.md) —
  Read-only Crow asset quality and release review.
- [**crow-release**](.apm/skills/crow-release/SKILL.md) — Versioned package
  preparation, validation, and publication.
- [**crow-testing**](.apm/skills/crow-testing/SKILL.md) — Reviewed feature
  scenarios organized by repository features, automated unit/integration tests
  (including PHP), and business-readable manual QA coverage; includes HTTP
  characterization and differential testing for REST/SOAP API modernization.

## Security

Report suspected vulnerabilities privately using the
[security policy](SECURITY.md). Do not post vulnerability details in public
issues or pull requests.

## Local development and release

From a Crow checkout, install dependencies and build a versioned bundle:

```powershell
apm install
apm pack --archive --output build
```

The resulting archive is `build/bcgov-crow-1.2.2.zip`. See
[crow-release](.apm/skills/crow-release/SKILL.md) for release gates and
[crow-agent-skill-authoring](.apm/skills/crow-agent-skill-authoring/SKILL.md)
for the asset authoring workflow.

Contributor PowerShell checks and every justified analyzer exception are
documented in [PowerShell analysis](.github/POWERSHELL.md).
