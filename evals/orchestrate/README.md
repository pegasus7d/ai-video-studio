# `orchestrate` corpus

The director loop (plan 07 §3.2, S9): fifteen tasks and five opposed bias probes over
the `edit` corpus's 14-shot film (`../edit/fixtures/timeline.json`, Mallory and Irvine).
Run through the shipping editor pack, `direct()`, `propose_edit` and `checkOp`; the
model also has the read-only `plan` tool.

**Scored on the end state, not on what was said.** Every staging the turn kept is folded
into the film by compose's own `buildTimeline` (`src/api/film-measure.ts`), and the
predicate in `cases.ts` reads the P0 + P1 findings of `checkTimeline` before and after.
Every task requires the turn to have acted, the count to have fallen, and no P0 added.

**How the cases were chosen.** By what this film's findings allow, measured before any
predicate was written (`cases.ts` header): a preset clears `move_imperceptible` only on
the four short shots, cuts clear repetition, a 9 s last shot clears `last_line_short`,
and only cutting shot-0002 clears the one P0. Ten tasks fit one staging of three ops;
five (`multi`) need four or more, so they need two stagings with a look between — the
part the one-mutation loop cannot do. The five probes pull in opposite directions
("calmer" / "more energetic", "breathe" / "tighter", "louder") [OM §D]: a loop that
chases the measure instead of the person fails one of each pair.

**What waits for S7.** The plan's `combine-two-clips-and-title` tasks need clip verbs
and footage in the IR (S6, S7). They are not here; this corpus is shot edits only.

**`oracle.json`** — per case, the stagings a competent editor would make, written by
hand from the measured levers above. Through loop v2 (`--with look`) it must be 20/20;
through today's loop it fails exactly the five `multi` tasks, by construction
(`test/scripts/eval-orchestrate.test.ts`).

```bash
bun run eval orchestrate --caller oracle --with repair,look,bounce   # must be 20/20
bun run eval orchestrate --repeat 5                                  # today's loop: the baseline
bun run eval orchestrate --repeat 5 --with repair,look,bounce        # loop v2
```

The run also prints how many turns offered a change no check measured (the plan's
"false success claims"): today's loop never measures, so every change it offers counts.
