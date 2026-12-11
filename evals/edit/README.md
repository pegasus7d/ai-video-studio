# `edit` corpus

Twenty editing instructions against one 14-shot film (Mallory and Irvine on Everest,
`fixtures/timeline.json`). Scored by the predicates in `cases.ts`, through the shipping
loop: the editor pack, `direct()`, `propose_edit`, `checkOp`.

**How the cases were chosen.** Round three of the ops eval (2026-12-11,
`docs/experiments.md`): eight vague instructions where a question is a fair answer,
twelve that name an op or a shot. Frozen since, except predicate 19 ("let the rain
shot breathe"), which now accepts a question — the film has no rain shot.

**`oracle.json`** — one reference answer per case: ops by shot id, or a question.
Converted from the 2026-12-11 host run (`host-answers.json`, 1-based shot numbers →
ids; removed with its runner, which the oracle caller replaces). Not yet re-read by a
person; that is listed in the record's `remaining`. `bun run eval edit --caller oracle`
must be 20/20 — less is a corpus or tool bug, never a model fact.

**`baseline.json`** — the accepted record. `--accept` only ratchets; it carries the
hash of `cases.ts`, `oracle.json` and the fixture, so editing any of them fails
`test/scripts/eval-baselines.test.ts` until it is re-measured.

```bash
bun run eval edit --caller oracle            # must be 20/20
bun run eval edit --repeat 5 --accept        # qwen baseline, five runs
bun run eval edit --repeat 5 --give tool     # ablation: no question, no "done"
bun run eval edit --repeat 5 --give target   # ablation: the reference shots named
bun run eval edit --repeat 5 --give no-examples
```
