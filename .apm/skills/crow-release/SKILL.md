---
name: crow-release
description: Prepare, validate, package, and publish a Crow version through GitHub Releases with explicit semantic-version and major-release decision gates.
---

# Crow Release

Use this skill when preparing or publishing a Crow release.

## Required context

1. Read [`modules/versioning.md`](modules/versioning.md).
2. Read `../crow-agent-skill-authoring/modules/public-release.md`.
3. Read `../crow-project-context/SKILL.md` and `crow.config` when present to
   identify existing public CI/CD and release references. Never copy private
   pipeline URLs or credentials into the repository.
4. Read [`templates/release-notes-template.md`](templates/release-notes-template.md).
5. Inspect the complete release diff and the latest published tag.
6. Do not load unrelated domain modules.

## Release notes standard

Use `templates/release-notes-template.md` as the starting structure for every
release draft. Replace narrative and version placeholders, remove unused
bullets, and retain exactly one `{{SHA256}}` token in the checked-in reviewed
notes. The approval-gated draft script replaces that token with the final
archive digest after packaging; do not replace it manually in
`.github/release-notes/v<version>.md`.

- title: `BCGov Crow - v<version>`;
- semver-accurate release type and a concise outcome-focused summary;
- highlights and changes that describe capabilities or behavior, not commit
  subjects or validation mechanics;
- validation results;
- exactly the versioned ZIP and SHA-256 artifacts;
- installation instructions.

Reviewed release notes must not contain HTTP(S) URLs; keep configuration URLs
in linked repository documentation instead. Run
`scripts/Test-CrowReleaseNotes.ps1` before merging. It resolves the current
package version and validates the actual reviewed notes with the same
placeholder, title, archive, and checksum rules used by candidate preparation.
The PR release-version check runs it against the proposed merge commit.

The tag, title, archive name, checksum filename, and version must agree. Do not
copy generated release text without reviewing it for internal URLs, credentials,
environment-specific paths, private repository names, or unsupported claims.
Release notes must be authored and reviewed by an LLM-assisted release author
or a maintainer using the complete release diff. Do not use raw commit
subjects, changed-file heuristics, or other deterministic summaries as
highlights, summary, or changes. Store the reviewed notes at
`.github/release-notes/v<version>.md` in the release commit.

## Prepare a version

1. Classify the complete release diff and apply user-decision gates from [`modules/versioning.md`](modules/versioning.md).
2. Run:

   ```powershell
   & .\.apm\skills\crow-release\scripts\Set-CrowVersion.ps1 -Bump Minor
   ```

   Use `Patch` or `Major` as appropriate. `Major` also requires `-ConfirmMajor`.
3. Review the version-only edits, run the Crow asset validator, run `apm pack --dry-run`, and complete the Crow agent/skill review plus rubber-duck review.
4. Commit and merge the prepared version through the repository's normal review process.

## Package and publish

Run publication only from the intended release commit on the default branch with a clean worktree:

```powershell
& .\.apm\skills\crow-release\scripts\Publish-CrowRelease.ps1 -Version 0.3.0
```

Without `-Publish`, the script validates and packages the archive, writes its SHA-256 checksum, and reports the exact GitHub release action without creating a release.

After the user explicitly approves publication, rerun with `-Publish`. For a major version, also pass `-ConfirmMajor`.

The publish script requires an existing remote tag and uses `gh release create --verify-tag --generate-notes --fail-on-no-commits`. It uploads both the package archive and checksum file. Never create or move a release tag implicitly.

The approval-gated draft workflow is implemented in
[crow-release-draft.yml](../../../.github/workflows/crow-release-draft.yml).
It follows successful same-repository main-push asset validation, prepares a candidate from
the exact validated commit, pauses at the protected `release` environment, then
rebuilds and creates a verified GitHub draft release after approval. Configure
required reviewers for the `release` environment before enabling tag creation:
any current wildcard CODEOWNER user may approve, and self-review is allowed
(`prevent_self_review=false`). The protected job checks the required reviewer
configuration through
the GitHub API before candidate checkout or execution and fails closed if
protection is missing, unreadable, or inconsistent. An environment name alone
is not an approval gate.
The workflow uses
[`New-CrowReleaseDraft.ps1`](scripts/New-CrowReleaseDraft.ps1) for deterministic
version, provenance, packaging, checksum, tag, draft-release, and reviewed-note
validation. The script does not generate release narrative text.
The workflow pins the APM installer to an immutable commit and verifies its
SHA-256 before execution. Checkout credentials are not persisted; the final
tag push receives a scoped token only for the release step.

## Approval-gated draft release

The implemented workflow uses `workflow_run` to identify
the exact validated `main` commit. Each job independently checks, before
candidate checkout or execution, that the event and authoritative validation
run describe a successful, completed `push` from this repository's own `main`,
with the expected asset-validation workflow and exact commit SHA. Fork and
pull-request validation runs cannot authorize release execution, even when
their head branch is named `main`. The prepared SHA is bound to the protected
job; if `main` advances while approval is pending, the workflow fails explicitly
and requires validation and approval of the new commit instead.

Every checkout uses the fixed trusted `refs/heads/main` ref, never a step-output
revision. Immediately after checkout, each job compares `HEAD` with its
independently authorized SHA before executing candidate code. A mismatch or
failed Git lookup stops the job, including when `main` advances during checkout.

Manual `workflow_dispatch` is allowed only from `refs/heads/main` and requires
an already successful same-repository main-push asset-validation run for that
exact SHA. It deliberately retries preparation even when the latest commit
has no release-relevant file changes.

For automatic runs, before preparing a candidate, it compares
that commit with its first parent and continues only when `apm.yml` or a file
under `.apm/` changed, including packaged skill and agent documentation.
Changes limited to files outside those paths, such as the top-level README,
`crow.config`, or GitHub workflow files, do not start release preparation. For
release-relevant changes, it builds and validates the archive, and stores
the rendered notes, checksum, version, and source commit SHA as workflow
artifacts. A protected `release` environment then requires an explicit
maintainer approval before a second job:

1. Confirms the approved version still matches `apm.yml` on `main`.
2. Independently re-verifies main-push validation provenance, the exact approved
   commit SHA, and the required environment protection before candidate code.
3. Checks out that immutable commit SHA and rebuilds the ZIP, notes, and
   checksum in the protected job. Do not trust uploaded executable content as
   the release source; uploaded artifacts may be compared against the rebuild
   only after their SHA-256 and source SHA are verified.
4. Re-runs the asset validator, package dry run, archive inspection, exact
   version-consistency checks, and release guards immediately before tag or
   release creation.
5. Creates and pushes the annotated `v<version>` tag if it is absent, failing
   closed if another run creates it concurrently.
6. Creates the GitHub release as a draft with the standard title, rendered
   notes, ZIP, and checksum.
7. Verifies the draft release and uploaded asset names and digests.

The release workflow requires the reviewed notes file from the exact validated
commit. The script substitutes the version and the retained `{{SHA256}}`
checksum token only in the generated candidate notes, then rejects any other
unresolved placeholder, URL-bearing, or inconsistent notes. It does not
generate narrative text.

This workflow adds a human decision point before tag creation and draft-release
creation. It must not infer a version from a branch name, silently overwrite
an existing tag or release, accept a lightweight tag, publish a draft
automatically, or place private provider values in release notes.

The APM-facing `stable` branch is advanced only after a stable GitHub release
is published. A successful main-branch asset-validation run seeds it from the
latest published release; later `release.published` events advance it
fast-forward-only to the newly published release. Drafts and prereleases do
not move it, and versioned release tags are never moved.

## Release validation sequence

Run the following checks against the exact release commit before approving or
publishing a draft:

1. Resolve the public-safe project configuration and release version.
2. Run the Crow asset validator and the complete Crow release test suite.
3. From the local agent session, run a Sonar scan using the
   `crow-sonar-scan` skill for the exact release branch and commit, then query
   the matching quality gate. Record only the project, branch, version, scan
   status, quality-gate status, and timestamp in session-local release evidence.
   Never put Sonar URLs, credentials, tokens, or provider responses in release
   notes, workflow files, package metadata, or the repository.
4. Run the APM package dry run, build the archive, calculate its SHA-256
   checksum, and inspect archive contents.
5. Verify the exact commit, version references, candidate provenance, annotated
   tag, draft title, draft state, and two expected asset names.

GitHub-hosted workflows do not run Sonar because the SonarQube server is
internal and inaccessible from GitHub runners. If the local Sonar MCP server or
quality-gate result is unavailable, stop the release validation rather than
treating the scan as successful.

## Completion gate

- Version classification matches the full diff.
- A major version was explicitly chosen by the user.
- Manifests and README versions agree.
- Release notes use the standard template and the title, tag, archive, and
  checksum names agree; the checked-in reviewed notes retain exactly one
  `{{SHA256}}` token for candidate substitution.
- Local agent Sonar scan completed for the exact release commit, its quality
  gate passed, and the result was collected in session-local evidence.
- Validation, package dry run, specialist review, and rubber-duck review pass.
- Worktree and release commit are clean and pushed.
- Archive contents are inspected and contain no evidence or local state.
- Artifact provenance, protected publishing, and checksum verification protect the package supply chain; they do not by themselves prove enterprise Zero Trust implementation.
- SHA-256 checksum exists.
- Any automated draft workflow is duplicate-safe, least-privilege, and stops
  before publication.
- The approval-gated workflow authorizes same-repository main-push provenance
  before candidate code, rebuilds the exact validated and approved commit,
  and verifies current CODEOWNER reviewers and allowed self-review on the
  `release` environment.
- Publishing occurs only after explicit user approval.
- The GitHub release and uploaded assets are verified after creation.
