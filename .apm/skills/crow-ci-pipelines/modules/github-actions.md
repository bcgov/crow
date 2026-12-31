# GitHub Actions CI

Use when the [CI router](../SKILL.md) selects GitHub. Follow the
[common quality boundaries](foundation.md) and the routed Java, .NET, or PHP
CI module.

1. Inspect existing `.github/workflows/`, branch rules, solution or wrapper
   files, lockfiles, test/coverage reports, and currently approved actions.
   Select PR and push triggers to avoid unintended duplicate runs; use
   `pull_request` for untrusted contributions. Never check out untrusted PR
   head code under `pull_request_target` or a privileged `workflow_run`.
2. Create a repository-specific workflow with `permissions: contents: read`
   by default; grant extra permissions only to the job that needs them.
   Prefer an action dependency lockfile; otherwise pin used actions and
   reusable workflows to verified full commit SHAs. Determine actual SHAs
   from the action's canonical repository, never invent one.
3. Set up the verified JDK, .NET SDK, or PHP runtime and extensions, restore using the project's lock or
   wrapper policy, run formatting/lint if configured, build, then run every
   discovered unit, integration, and UI test suite and enforce the configured
   coverage and audit gates. Follow the common artifact rule for database
   changes. For Java use the repository's Maven/Gradle wrapper when present;
   for .NET use its actual solution/project and locked restore only when
   lockfiles are present; for PHP install with the project's verified Composer
   version and committed application lockfile. Cache dependencies only with safe scopes and
   manifest-based keys.
4. Separate untrusted validation from publishing, signing, deployments,
   or secret-backed scans. Follow the shared Sonar decision; when an
   approved GitHub integration is used, confirm its event and token
   permissions before enabling PR analysis. A successful scan upload is
   not a passed gate; use an approved pinned quality-gate action or the
   scanner's bounded wait setting when the gate must block the job.
5. Run `actionlint` when installed (or the repository's established
   equivalent), execute the build/test commands, then verify that a
   real failing test, missing coverage report, failed audit, or failed
   quality gate would fail the job. State when GitHub-side execution or
   branch protection cannot be checked locally.

## GitOps promotion manifest

Only when adopting CD's [same-repository GitOps profile](../../crow-continuous-delivery/modules/github-gitops.md),
publish one artifact named **`release-manifest`** containing exactly
`release-manifest.json` after all required build/test/security gates pass.
Use its small, secret-free JSON contract:

```json
{
  "schemaVersion": 1,
  "buildRunId": "__ACTUAL_GITHUB_RUN_ID_AS_STRING__",
  "sourceRevision": "__ACTUAL_FULL_SOURCE_COMMIT_SHA__",
  "image": {
    "repository": "__VERIFIED_IMAGE_REPOSITORY__",
    "digest": "__ACTUAL_BUILDER_SHA256_DIGEST__"
  }
}
```

These are placeholders, not a valid published manifest. CI derives run ID and
source revision from the actual trusted run and repository checkout, and the
repository/digest from the successful image publication result. Do not accept
dispatch-supplied identity as proof, rebuild to discover a digest, or guess
which producer ran. Validate nonempty fields, a full 40-character source SHA,
lowercase `sha256:` plus 64 hex characters, exact run binding and absence of
secret values. Serialize JSON rather than interpolate expressions into shell
source. Pin the approved artifact-publishing action and enforce missing-output
failure before publication.

The consumer checks the actual successful run, expected workflow, trusted
branch/event, same repository, artifact and image identity. Configure artifact
retention to cover the agreed promotion/recovery window; an expired/deleted
manifest blocks promotion and does not justify fabricating new proof.
The profile is optional: preserve another established artifact contract unless
its owner explicitly adopts the adapter. Missing producer implementation is
CI work, not permission for CD to invent a manifest.

Use [GitHub's secure-use guidance](https://docs.github.com/en/actions/reference/security/secure-use)
and [workflow syntax reference](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)
for current syntax and security behavior.
