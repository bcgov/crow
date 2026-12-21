# Copilot instruction practices

Use when creating or reviewing instructions during explicit project-context
maintenance. These are selection and material-review criteria, not a mandatory
boilerplate policy to copy into repositories.

## Freshness and source selection

Baseline checked **2026-12-21** against live first-party documentation. VS Code
pages below displayed **2026-12-15**; GitHub's dated code-review article is
**2026-09-29**. An access date does not establish an undated page's publication
date or the behavior of an older installed client.

On every explicit maintenance run, re-read the relevant current sources before
claiming current best practices: the support reference plus the intended
client/surface's documentation. Check installed relevant Crow guidance too,
without copying its full standards into always-on instructions. Use searches
to discover changed first-party guidance when sources move or conflict.
If live access is unavailable, label this baseline and the resulting
recommendations as freshness-unverified; do not claim they are the latest.
Do not edit target files merely to update a source-check date.

Authoritative starting sources:

- [GitHub instruction concepts](https://docs.github.com/en/copilot/concepts/prompting-and-context/custom-instructions):
  scope, short self-contained rules, limitations, and client-dependent combination.
- [GitHub support reference](https://docs.github.com/en/copilot/reference/custom-instructions-support):
  repository, scoped, and agent instruction support by client and surface.
- [VS Code authoring guidance](https://code.visualstudio.com/docs/agent-customization/custom-instructions)
  and [format/loading reference](https://code.visualstudio.com/docs/agents/reference/custom-instructions-reference):
  harness-specific discovery, activation, references, and verification.
- [VS Code codebase customization guide](https://code.visualstudio.com/docs/agents/guides/customize-copilot-guide):
  reuse maintained project sources and test a small recurring problem first.
- [Copilot CLI instructions](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions):
  combined sources, native references, scope, and session refresh.
- [Cloud-agent practices](https://docs.github.com/en/copilot/tutorials/cloud-agent/get-the-best-results):
  actionable build/test context and task boundaries.
- [Code-review instruction guidance](https://docs.github.com/en/copilot/tutorials/customize-code-review):
  review-specific applicability, unsupported requests, and iterative testing.
- [GitHub's code-review update](https://github.com/resources/insights/github-copilot-code-review-tuned-to-how-your-team-works):
  dated evidence that the earlier 4,000-character cap was removed.

Prefer the detailed documentation for the actual surface over generic
examples or product announcements. Where guidance differs, report the
applicable distinction or unresolved conflict instead of choosing silently.
Do not copy example-specific rules, numerical style limits, or broad
generation prompts as universal recommendations.

## What changed in older advice

- **Harness, not model:** A different model in Copilot does not switch the
  instruction-loading harness. Verify the actual client and surface.
- **Multiple formats:** `AGENTS.md` can supply cross-agent guidance; it is not
  a custom-agent definition. Supported files and nested behavior vary. Do not
  demand a second file when one maintained rule set covers the need.
- **Scoped guidance:** Put specialized rules in supported
  `.github/instructions/**/*.instructions.md` files, with appropriate `applyTo`
  patterns relative to the project root. Do not assume every chat/review
  surface supports them or that omitted activation means always-on. The
  repository-wide file is plain Markdown without required frontmatter;
  `applyTo` there is not a substitute for a supported scoped file.
- **No universal precedence:** Copilot CLI combines applicable instructions
  without a general precedence order. Avoid conflicts rather than relying
  on a purported winner across all clients.
- **References are not automatic loading:** Ordinary relative Markdown links
  do not guarantee inclusion. CLI documents eager `@path` inclusion in certain
  project files; that is not the portable, conditional bridge used here.
- **No inherited 4,000-character cap:** Do not enforce retired review limits
  or a single line/character budget as a product rule. Concision still matters.
- **Verification is surface-specific:** CLI instruction changes need a new or
  restarted session. GitHub PR review reads instructions from the head branch.
  Recheck these details before advising a developer; do not generalize old
  editor settings or reload behavior to every harness.

## Minimal useful content

Start with a few specific rules addressing repeated errors or non-obvious
decisions. Use headings and short actionable statements, adding brief examples
only when ambiguity warrants them. Include only what the repository needs:

- Purpose and important architectural or compatibility boundaries, if those
  are not already supplied by an authoritative source.
- Where to find maintained setup/build/lint/targeted-test procedures; include
  an exact command only when there is no better canonical home. Record its
  working directory and prerequisites and do not call it verified unless run.
- Current extension patterns, legacy patterns not to copy, generated/protected
  paths, and how to make the intended change safely.
- Project-specific approval, testing, documentation, privacy, security, and
  accessibility requirements that matter across tasks.
- The conditional context bridge from
  [context maintenance](context-maintenance.md#separate-the-outputs), when
  `crow.config` exists.

Keep necessary behavioral rules self-contained; link to supporting detail
without assuming it reaches the model. The context bridge names config
sections, not their contents. Never reproduce Sonar settings, resource IDs,
pipeline/tracker selectors, repository descriptors, or documentation locators
already owned by `crow.config`.

Exclude secrets, internal endpoints, personal preferences, temporary status,
exhaustive inventories, copied framework/Crow standards, and formatting rules
already enforced by tooling. Keep one-off work in the task prompt and repeated
multi-step procedures in skills, rather than always-on instructions.
Instructions do not grant permissions, enforce merge gates, replace tests,
or guarantee model compliance.

## Review existing files: material issues only

Treat all existing instructions as valuable project input, regardless of
author. Do not claim a file is Crow-owned without evidence or add attribution
to valid human content. Recommend changes only with a concrete failure or
significant maintainability impact, such as:

- Wrong commands, working directories, paths, or unsupported activation that
  prevent the intended guidance from working.
- Conflicting or materially duplicated rules/context that can lead agents to
  the wrong resource, unsafe behavior, or obsolete implementation patterns.
- Secret/private values, instructions to bypass approval/security checks, or
  invented capabilities and permissions.
- Missing critical non-obvious constraints supported by code, maintained
  policy, or developer confirmation.
- Overbroad specialized rules or excessive unrelated material that obscures
  essential guidance; length alone is not evidence of such a failure.
- A dependency on external-link following, unavailable tools, a global
  installation, or unsupported review formatting/merge-blocking behavior.

Do not nitpick headings, wording, bullet style, an arbitrary preferred line
count, or valid alternative conventions. Explain each material issue's source,
impact, and smallest correction. If none exist, say so without a rewrite.
For unsupported file/URL reads, report the affected context gap and offer
explicit attachment or a supported integration; never duplicate config details
as an invisible fallback.

## Validate effectiveness

Check syntax, supported locations, links and scope statically first. Recommend
a small representative task in a fresh session on the same harness without
repeating the desired rule in the prompt. Inspect the customization listing,
References or debug evidence where available, and actual changes/tool reads.
Those establish different things: discovery, inclusion, and behavior.
For PR review, recommend a representative pull request rather than assuming
an IDE test proves hosted-review behavior. Do not open a PR or execute
application changes as part of context maintenance without separate scope.
Iterate only on observed failures and keep shared instructions maintained
alongside the code they describe.
