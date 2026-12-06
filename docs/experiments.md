# Experiments

One row per thing tried. **Including failures** — the point is that a future agent does not
re-discover them. Required before changing a default in `profiles/base.yaml`.

| Date | Hypothesis | Change | Bench delta | Verdict | ADR |
|---|---|---|---|---|---|
| | | | | | |

## How to add a row

1. `bun run bench --label before`
2. Make the change (usually a profile param, not code)
3. `bun run bench --label after`
4. `avs bench:compare before after`
5. Add the row. If kept and it changes a default, write an ADR.
