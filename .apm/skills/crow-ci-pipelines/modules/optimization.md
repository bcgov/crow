# CI optimization

Use when authoring or migrating CI, or assessing build speed or parallelism.

1. Ask for representative run logs, source revision, definitions, and the
   repository/solution/project locations when not already available. Inspect
   project references, actual commands, test and artifact dependencies, and
   job durations. Compare warning categories and counts on matching revisions
   where possible; identify repeated diagnostics from parallel builds and
   disclose mismatched revisions. Do not suppress warnings to improve counts.
2. Measure queue time, critical path and, when available, CPU and disk
   contention across agents sharing a host. Ask about agent count, pool
   concurrency and host placement. If unknown, record capacity as unknown;
   do not assume an agent count or cap jobs for that reason alone. Use
   project dependencies and build/test commands to design independent jobs
   for parallel execution. If that evidence is incomplete, label the graph
   provisional and identify what is missing; missing run logs alone do not
   block a provisional design. The provider schedules jobs subject to its
   capacity and limits. A pool with one usable agent schedules separate jobs
   sequentially. More agents do not guarantee more capacity or faster builds.
3. Compare independent jobs with a shared-first dependency graph. A shared
   job may lengthen the critical path; account for its restore, build, upload
   and download time. Separate jobs have isolated workspaces: reuse across
   agents requires explicit artifact transfer and verified SDK, configuration,
   target framework, restore assets and generated-output compatibility. Do
   not assume `bin`/`obj` or `--no-build` are portable across jobs.
4. If logs are unavailable, propose a clearly provisional initial design
   without claiming a speedup. Request a representative run before further
   optimization; report remaining opportunities and unmeasured constraints.
   Never run a remote pipeline without separate authorization.
