# Target-informed security investigation

Apply to full security reviews on every technology stack. For a focused review
or remediation, apply it only to the finding and its in-scope paths; it does not
authorize a wider audit or edits. Preserve the evidence, classification, safe
execution, and output contracts in [review-foundations.md](review-foundations.md).
Use [research integrity](../../crow-agent-skill-authoring/modules/research-integrity.md)
for discovery, directed searches, provenance, and source-first challenges.

## 1. Establish the actual target

Record the service/repository boundaries and reviewed revision; distinguish
application code, dependencies, custom native/FFI/extension code, and external
runtime or hosting controls. Inventory relevant runtime/framework/server
releases, extensions, request/message lifecycle, early parsing and callbacks,
and process/thread/pool/worker reuse after success and failure.

Separate declared constraints, resolved build artifacts, local tool versions,
and observed deployment evidence. A manifest range, lockfile platform setting,
local CLI, or mutable image tag does not establish a deployed patch level.
Where available, trace immutable image/package/SBOM evidence to the deployment
and check distro/vendor package revisions and security backports against the
applicable advisory. An upstream version string alone neither proves a
backported package vulnerable nor proves a deployment patched. Record missing
or stale deployment evidence as `Unknown`, with the verification needed.

An application audit consumes applicable official runtime, extension, server,
and library advisories; it does not automatically audit upstream engine source.
Engine-source investigation needs explicit target scope, or engine/native code
that is itself part of the in-scope source. Do not fetch unrelated repositories
or execute a reproducer merely because an advisory mentions them.

## 2. Select relevant historical primitives

Before the domain passes, review a bounded set of maintainer advisories, older
security fixes, regression tests, prior audits, and relevant issue history.
Use observed components, lifecycle hooks, trust boundaries, and exposed
features to select applicable root patterns, including older or less-prominent
ones rather than only recent headline CVEs. Model recollection is a discovery
hint, not a verified historical source or proof of applicability.

Record the source, abstract failure mechanism, reason it fits this target,
and an initial falsifier. If history is unavailable, state the gap and proceed
with the baseline domain review; do not invent a catalog or claim no relevant
history exists. Historical theories supplement, never replace, broad domain
and attack-surface coverage. Fix the service/search/time bounds before tracing;
stop or resume explicitly when they are exhausted.

## 3. Investigate falsifiable hypotheses

For each retained theory, record:

`sourced invariant -> reachable entry -> failure point -> surviving consumer
-> strongest defense -> discriminating check`

Identify attacker influence, intermediate guards, ordering, and the actual
consumer of the affected state or sink. Seek patches/backports, input bounds,
rollback/reset, process termination/isolation, and alternative enforcement
that would refute the proposed path. Verify semantics against source,
configuration, tests, and official documentation instead of assuming framework
behavior. A keyword match or historical similarity is not a finding.

Refute only the path and preconditions the evidence rules out. Absence of one
SAPI, callback, gadget chain, or configuration does not refute other paths in
a multi-path advisory; class allowlists do not establish native decoder safety.
Retain `Confirmed` or `Probable` only under the existing evidence rules.
Record unresolved or refuted theories as coverage notes, not speculative
finding counts; use the existing stateful ledger when applicable.

## 4. Trace exceptional paths and later consumers

Across stacks, examine:

`publish shared state -> fallible work -> skipped commit/cleanup/reset
-> teardown or a later request/message consumes invalid state`

Check partial initialization, counts/ownership published before validation,
early callbacks, and cleanup gated on a flag set only after fallible work.
A request may visibly fail yet leave shared, static, singleton, pooled,
thread-local, session, cache, or worker state for another consumer. Verify
whether that worker and state actually survive; do not infer reuse from a
runtime name alone. Apply [stateful-logic-review.md](stateful-logic-review.md)
to affected paths, including those with no database write.

Include pre-controller/pre-handler parsing, middleware, binders, session
decoders and wrappers in the entry inventory. Apply the consumed/decoded input
and parser-amplification checks in
[api-and-session-security.md](api-and-session-security.md#api-input-validation).
Use bounded deterministic exception/cancellation/limit stubs where possible,
not resource-exhaustion payloads. Runtime execution still needs the applicable
approval and isolated disposable target; shared environments are not test beds.

## 5. Check bounded structural variants

After confirming a defect, abstract its preconditions, defective ordering or
sink, missing defense, and consumer. Search the same service's sibling helpers,
wrappers, lifecycle hooks, and alternate entries for that structure, not merely
the same CVE name or token. Record query/revision/budget bounds, candidates
examined, verified defenses, and unreviewed paths. Verify each candidate
independently; neither duplicate findings nor expand confidence from similarity.

Stop when the declared service/search/time bounds are reached. Request approval
before expanding scope. In ticket-only remediation, newly verified sibling
defects are open items for separately approved work, not permission to change
files or create tickets outside the validated backlog.

## Record without changing report schemas

Summarize target/deployment evidence, historical sources, hypothesis outcomes,
variant bounds, and verification limits in the report's existing architecture,
manual-analysis, evidence, and limitations sections. Keep exact private search
records in session evidence. Preserve `SEC-NNN`, synthesis domains/counts, and
all schema fields. Entry-point coverage and a clean scan do not prove all
states, failure paths, deployment settings, or upstream engines were reviewed,
and cannot guarantee the absence of vulnerabilities.
