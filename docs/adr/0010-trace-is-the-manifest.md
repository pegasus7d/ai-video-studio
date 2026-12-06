# 0010 The trace IS the manifest — one table, not two
Status: accepted
Decision: There is no separate trace file. The `artifacts`, `stage_runs` and `run_artifacts` tables serve caching, resume, debugging and benchmark timings. `avs trace --json` is an export, never a source.
Why: Two mechanisms recording the same run will disagree eventually, and the one nobody reads will be the one that is wrong. Sharing the table with resume logic means a drifted trace would break resume, so it cannot drift silently.
Consequence: If a fact is not a column, it is not recorded. Anything an agent needs to debug a unit must be added to the schema, not to a log.
