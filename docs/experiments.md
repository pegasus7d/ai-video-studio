# Experiments

One row per thing tried. **Including failures** — the point is that a future agent does not
re-discover them. Required before changing a default in `profiles/base.yaml`.

| Date | Hypothesis | Change | Bench delta | Verdict | ADR |
|---|---|---|---|---|---|
| 2026-12-06 | mlx_audio and mlx_whisper keep stdout clean enough for the JSONL protocol | — | — | **False.** mlx_audio prints "Creating new KokoroPipeline" to stdout and corrupted the stream mid-batch. `_proto.py` now captures the real stdout at import and rebinds `sys.stdout` to stderr. | — |
| 2026-12-06 | Mock STT output is representative enough to validate compose | — | — | **False.** Whisper emits words that overlap their neighbour and overrun the clip; the mock never did, so Timeline validation failed on first real data. compose now normalises cue boundaries. | — |
| 2026-12-06 | FLUX.2-klein needs ~24 GB on disk, so a lighter model is required for 16 GB | `mlx/flux2-klein` now loads `mflux-community/flux2-klein-4b-mflux-q4` via `model_path` instead of the upstream repo | 23.7 GB -> **4.6 GB** on disk | **Kept.** The upstream repo bundles every precision; only the quantized weights are ever loaded. Checked the alternatives first — Z-Image-Turbo q4 is 5.9 GB and Fibo-lite q4 is 7.8 GB, so FLUX.2-klein is the *smallest* at equal precision. Published "Z-Image fits 16 GB, FLUX.2 needs 24 GB" advice compares unquantized FLUX with quantized Z-Image. | — |
| 2026-12-06 | Choosing an image per beat needs an agentic system | embedding retrieval with `nomic-embed-text`, cosine match against sidecar descriptions, threshold 0.62 | character beats 0.72-0.78, scene beat 0.52 | **False — it is a retrieval problem, and the literature agrees.** Clips2Story and VideoRAG use cross-modal embedding search and confine the LLM to selecting and sequencing from an already-retrieved pool. Filename matching, which this repo had, is the documented LEXICAL FALLBACK tier, not the primary. ADR 0013 holds: no agent framework is warranted. One caveat from the papers — pure semantic matching discards "structurally useful but semantically tangential" material, so best-similarity is not always the best edit. | — |
| 2026-12-06 | A manifest row is enough to call a unit fresh | `isFresh` now checks every recorded path still exists | a run reported "14 reused, done in 0.1s" and produced nothing | **False, and it invalidated an earlier claim of mine.** I had "proved" resume by deleting `runs/` and re-running — but `artifacts/` was intact, so the test never touched this. Delete `artifacts/` and the manifest cheerfully reports success while writing no files. Resume is a promise about OUTPUT, not about rows. | — |
| 2026-12-06 | critique-and-revise only improves phrasing | — | changed "Four years" to "Three years" | **False — my pipeline corrupted a fact the model had got right.** The draft said four years, matching the notes; the critique only called the phrasing "clear but can be simplified"; the revise silently wrote three. The grounding check missed it because `figures()` matches numerals of 3+ digits, so a number written as a WORD is invisible. Two bugs of mine, not the model's — found only because the user pushed back on my "the model is the limit" conclusion. | — |
| 2026-12-06 | A deterministic check can catch LLM invention without a second model | `shared/grounding.ts`: proper nouns and figures in the narration that appear nowhere in the notes, then one targeted revise pass | caught 3/3 real hallucinations, 0 false positives | **Kept.** Every error observed was a proper noun or figure absent from the notes — "Director Jon Watts", "Iron Man", "Doctor Strange", "Smithsonian", "South Summit" — so no model is needed to find them. It is a smoke alarm, NOT a fact checker: it cannot see a wrong relation between two supported terms ("Zendaya directs"), and it misses a lone proper noun opening a sentence, which is the price of not false-alarming on every capitalised sentence. | — |
| 2026-12-06 | Factual safety and readable narration can both be had from a 7B model | — | accuracy fixed, prose collapsed | **False — the two trade off.** With grounding, the revise pass and "say less rather than invent", the Spider-Man script became factually perfect and editorially useless: it recited the notes, narrated the "Explicitly unknown" heading as content, and titled its sections "Confirmed Details" and "Unconfirmed Information". Accurate OR fluent, not reliably both. A larger model, or a human editor, is the actual answer. | — |
| 2026-12-06 | Grounding the prompt with source notes makes a 7B model factually safe | `ScriptIn.sources`, read from `fixtures/<dir>/sources.md`, injected into every prompt | hallucination much reduced, NOT eliminated | **Necessary but not sufficient.** With notes, the Mallory script got the north ridge, the dates and the 1999 discovery right. It still invented a "South Summit", and claimed Irvine's camera was "in the Smithsonian collection" when the notes say it was never recovered. On the Spider-Man fixture it named **Jon Watts** as director when the notes say Destin Daniel Cretton, and never mentioned Cretton at all. A model that contradicts an explicit source line cannot be trusted unreviewed. | — |
| 2026-12-06 | Passing the previous section's tail is enough context between turns | pass the FULL outline, all prior sections, and per-section fact allocation; make the word target a ceiling not a quota | section overlap 100% -> 49% -> 7% | **Kept.** Three separate causes: no view of the whole outline, no view of what was already written, and a word QUOTA that made the model pad from memory once its allocated facts ran out. The quota was the subtle one — allocating facts cut repetition and immediately *increased* invention until the quota became a ceiling. | — |
| 2026-12-06 | qwen2.5:7b-instruct can write factual documentary narration unaided | — | — | **False, and it is the product risk, not a bug.** A 2-minute script on Mallory and Irvine (1924) opened with "Edmund Hillary and Tenzing Norgay stand at the South Col" — they summited in 1953 — and routed the pair up the Lhotse Face and Khumbu Icefall, both on the *south* side; they climbed the north ridge. Fluent, confident, wrong. `00-overview` ranks the script FIRST for perceived quality, so for history this needs grounding (source text in the prompt), a larger model, or human review. Not solvable by prompt polish. | — |
| 2026-12-06 | A migration that passes the test suite is safe to ship | gave `stage_runs.seq` a default; added a static check that no migration adds NOT NULL without one | broke the real manifest, passed 266 tests | **False.** SQLite accepts `ADD COLUMN NOT NULL` with no default on an EMPTY table and refuses it on a populated one. Every test starts from a fresh database, so the only case a user actually hits — upgrading a database with data — had no coverage at all. | — |
| 2026-12-06 | A millisecond timestamp is enough to order events within a run | added an explicit `seq` column to `stage_runs` | a flaky test, ~1 run in 3 | **False.** Mock stages finish inside a millisecond, so two stages routinely share a `startedAt` and the tie broke arbitrarily — trace listed `beats` before `script`. Execution order is now recorded, not inferred from the clock. | — |
| 2026-12-06 | `small_text_encoder` is a free memory saving for FLUX.2-klein-4B | turned it off (`AVS_IMAGE_SMALL_TEXT_ENCODER=0`) | 20 min hang -> 24 s per image | **False, and expensive.** mflux's `Flux2SmallTextEncoder.load()` fetches a SEPARATE repo (`AiArtLab/qwen3-0.6b-4b-adapter`) plus more encoder weights that the q4 build does not ship, so enabling it silently starts another download. The q4 repo's own `text_encoder/0+1` are already on disk. | — |
| 2026-12-06 | RSS is a usable proxy for an MLX model's memory | switched to `mlx.get_peak_memory()`, reported per unit | RSS 0.06–3.18 GB vs MLX 4.9 GB | **False.** MLX allocates through unified memory that `ps` reports inconsistently — sampling the same generation gave a 50x spread. Measured: **4.9 GB @ 960x544, 6.03 GB @ 1920x1088**. `ramGB` is set from this, not from a guess. | — |
| 2026-12-06 | A provider may report the image size it was asked for | sidecar reads the produced file instead | — | **False.** FLUX rounds both dimensions down to a multiple of 16, so a 960x540 request returns 960x528. The manifest had been recording the request, which is a false value in a column ADR 0010 says must be the truth. | — |
| 2026-12-06 | zoompan's `d` sets a shot's length | — | shots were 24x too long | **False.** `d` is output frames PER INPUT FRAME; `-loop 1 -t 1` fed it fps frames. One input frame per shot now. | — |

## Can a 7B say what period a film is set in?

**2026-12-12 · qwen2.5:7b-instruct, temperature 0 · six real topics from this repo**

The gap was measured the hard way: "How a Roman aqueduct carried water" produced men
in modern hard hats, because the era lived in the topic and never reached the image
prompt. Setting it by hand fixed that film and left the next one to whoever remembered.

| topic | answer |
|---|---|
| How a Roman aqueduct carried water | `Roman Period` |
| The last climb of Mallory and Irvine | `1920s` |
| How a lighthouse works | `""` |
| why volcanoes erupt | `""` |
| The story of Spider-Man | `""` |
| the deep sea | `""` |

**Six for six**, and four of those six are the answer that matters more: nothing. A
documentary about the deep sea given "Victorian" would be worse than one given no
anchor at all, because every shot obeys it — a wrong anchor is more damaging than a
missing one.

"The last climb of Mallory and Irvine" → `1920s` is the one worth noting. It was 1924,
the topic does not say so, and that film's own shots have been drawn period-free until
now.

**It is a parameter, not a prompt.** Derived inside a provider it would never reach
`paramsHash`, so two runs of one topic could draw different centuries and the manifest
would call them the same artifact. In the params it hashes like anything else.

**It only rewrites an untouched default.** A style set by hand is a decision, and
prefixing a derived era onto it would override a person with a guess.

---

## Do the stage agents obey their own packs?

**2026-12-11 · every recorded call in the manifest · `scripts/eval-packs.ts`**

Three of four agents shipped instructions with no number beside them, and two of those
have pack hashes that reach `artifactId` — editing the narrator's voice invalidates
every script the old wording wrote, with nothing measuring whether the new wording is
better.

These are not judgements of prose. They are each pack's OWN prohibitions, which is the
only reason they can be automated: a model told "no bullet points" either used them or
did not.

| pack | calls | clean |
|---|---|---|
| narrator | 63 | **63 (100%)** |
| shot-designer | 13 | **13 (100%)** |

**The corpus is the manifest**, deliberately. It is what the model actually wrote, on
real topics, at the lengths people asked for — and unlike a hand-written corpus it
cannot drift away from the product.

**The first run said 73%, and it was wrong.** It reported 27 `no-bullets` breaches by
the narrator; every one was a `critique` call, which is *asked* for a bulleted list of
faults. `outline` returns JSON. Both use the narrator's pack and both are different
TASKS, so the mapping is by purpose now, not by pack. That is the fifth time in one
evening that the harness rather than the thing was the fault — 30/15/85 on one
instruction, 35 from an unsayable schema, and now 73 from a misrouted corpus.

**What this does not say.** Nothing here judges whether narration is GOOD. It is a
floor and a regression gate: if a pack edit makes the model start emitting headings or
addressing the viewer, this catches it on the next run. Whether the prose is worth
hearing is still a person's job, and pretending otherwise would turn a measurement into
a scoreboard.

---

## Does the pipeline repeat itself, and how often?

**2026-12-11 · `repeats_itself`, a new film-check rule**

Found by hand while running the host experiment: a 14-shot film about Mallory and
Irvine had four pairs of shots saying the same thing twice. `check_film` reported
eighteen findings on that film and not one of them was this, because every rule it
had measured TIME.

The rule, run against every film on disk:

| film | repeats |
|---|---|
| the 14-shot Mallory film | **4** |
| the other eight | 0 |

So it is not endemic — it is what a 7B does when asked for a long script and given a
thin topic: it runs out of facts and restates. Shots 3 and 10 are both Odell seeing
two figures; 5 and 12 are both Mallory's body in 1999; 6 and 13 are both the Vest
Pocket Kodak; 7 and 14 are both whether they reached the summit.

**Measured by longest common subsequence over WORDS, not characters or a word set.**
Words so that "located" against "discovered" costs one difference rather than nine; a
subsequence rather than a set so that order still counts — by word-set, "the
lighthouse guides ships" and "ships guide the lighthouse" are 0.67 alike and the rule
would fire on every film about one subject. A rule that fires constantly is a rule
people turn off.

**Deliberately not mechanically fixable.** Arithmetic finds the pair and cannot say
which of the two to cut — usually the later one, but not when it is the better
written, and cutting loses its narration for good. That is the shape of thing the
editor agent is for: the check names the fault, a person or a director picks the shot.

---

## The eval spine: an oracle first, then qwen with its spread (plan 07 S1)

**2026-12-12 · `edit` corpus (20 utterances, 14-shot film) · pack `cd085e64` ·
`bun run eval edit`**

The harness is checked before the model is read. `--caller oracle` plays the reference
answers (`evals/edit/oracle.json`) through the same `direct()` → `runTool` →
`propose_edit` → `checkOp` path the model faces: **20/20**, so the tools, the schema and
the predicates can all be satisfied. `test/core/decision-covers-tools.test.ts` adds that
every reference answer can also be *said* under `decisionSchema`.

| date | corpus | model | change | before (min/med/max) | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | edit | oracle (reference answers) | S1 oracle caller | — | 20/20/20 | gate met (must be 100 %) | answers converted from the 2026-12-11 host run, not yet re-read by a person |
| 2026-12-12 | edit | qwen2.5:7b-instruct | first baseline, 5 runs (accepted, `evals/edit/baseline.json`) | — | **15/15/16** of 20 | first baseline | one 14-shot film; 20 utterances; oracle not re-read by a person |
| 2026-12-12 | edit | qwen2.5:7b-instruct | `--give tool` (no question, no "done": the schema only offers the tool) | 15/15/16 | 16/16/17 | no change | as above; an ablation, not a pack change |
| 2026-12-12 | edit | qwen2.5:7b-instruct | `--give target` (the reference answer's shot ids appended to the request) | 15/15/16 | 16/17/17 | no change | as above; the ids come from the oracle, so this is an upper bound on pointing |

**What the ablations say, read with the failure counts rather than the totals.**
Taking the question away (`--give tool`) turns every `asked-when-clear` into
`wrong-target` (19 over 5 runs, 0 asks). When forced to act on "the last shot is too
short" and "the ending feels rushed", it acts on a shot that is not the last one. So the
hedging question was covering for a pointing error, not for a correct answer it lacked
the nerve to give. Naming the target (`--give target`) halves `asked-when-clear` (17 → 8)
but does not end it: given `shot-0013`, it still asks "Should we extend 'shot-0013'…?".
"more dynamic overall" fails in every run of every row by staging non-`motion` ops. That
is a choice of verb, which neither ablation gives away. No row clears the baseline's max of 16
with its min, so under E3 none is evidence of an improvement, only of where the loss is:
in pointing at "last"/"ending", and in a habit of asking after the target is known.
`--give no-examples` was not run.

**Where the 7B loses, counted by code** (failure kinds over the 5 runs): `asked-when-clear`
17, `wrong-target` 6, `refused` 0, `shotgun` 0, `empty` 0. The same four cases fail
every run: "give the first shot more room", "the last shot is too short", "the ending
feels rushed", "too much zooming". Usually it asks a hedging follow-up ("Should I also
consider retiming shot-000…?") when the shot is already named. The six `wrong-target`
are "the last shot is too short" acting on another shot (3) and "more dynamic overall"
staging two ops with no `motion` (3).
This is the failure the 2026-12-11 row named by hand; it is now a count.

**The spread is one case.** 15–16 across five runs, which is narrower than the
two cases the two-run note below guessed. Under E3 a change to this pack counts as
better only if its min is **17** or more.

---

## How noisy is the editor eval?

**2026-12-12 · same pack `cd085e64`, same corpus, same model, two runs**

| run | usable | asked | per turn |
|---|---|---|---|
| first | 16/20 (80%) | 10 | 10.9 s |
| second | **14/20 (70%)** | 11 | 6.6 s |

**Nothing changed but the sampling.** Temperature is 0.2, not 0, and twenty cases
means one case is five points — so the run-to-run spread is about two cases.

**So 70, 80 and round three's 85 are one number, not three.** Any claim that a change
to this pack helped or hurt needs a margin wider than ten points, or more cases, or
both. Recording this is the point: a measurement whose noise nobody has quantified is
a measurement that will be used to justify whatever the last run happened to say.

The eval record stores a single score because that is what the gate needs — the number
is stale when the pack changes — but reading one as evidence of improvement is a
mistake this file now refuses to let anyone make quietly.

---

## The editor agent through the real loop

**2026-12-11 · qwen2.5:7b-instruct · pack `cd085e64` · 20 utterances, 14-shot film ·
`scripts/eval-editor.ts`**

The first number measured through what SHIPS — the pack, `localModel`, `direct()`,
`propose_edit`, `checkOp` — rather than through a bespoke script. Every earlier round
called `chat()` directly with its own prompt.

| | first attempt | after the fix |
|---|---|---|
| usable | 7/20 (35%) | **16/20 (80%)** |
| refused | 7 | **0** |
| asked | 13 | 10 |
| per turn | 8.1 s | 10.9 s |

**The 35% was a fact about the schema, not the model.** `propose_edit` requires `ops`
and `facts`; `decisionSchema` offered neither. The editor could not make one valid
call in twenty, so it asked thirteen times and gave up seven — which is what anyone
does when every action they try is refused. The fix is
`test/core/decision-covers-tools.test.ts`: every required argument of every local tool
must be sayable by the model or injected by the loop, or the build fails.

**Not comparable to round three's 85%**, and the difference is not a regression. Round
three asked for an ops array in one constrained call. This chooses a TOOL, then fills
its arguments, then is held to `checkOp` — one more level of indirection, and a real
`propose_edit` behind it. 80% is the figure for the product; 85% was the figure for a
script.

**The cost of the loop is real.** 10.9 s a turn against round three's 2.3 s, because a
turn is now several model calls rather than one.

**The failure mode is specific and nameable.** Three of the four failures are the same
thing: it ASKED when the instruction already named its target — "give the first shot
more room", "the ending feels rushed", "too much zooming". The pack says to ask only
when it genuinely cannot tell which shots are meant, and over-asking is the safe
direction to be wrong in, but it is wrong. The fourth acted on the wrong shot.

**Deliberately not tuned further.** Editing the instruction and re-running until the
number rises is overfitting a twenty-case corpus, which is how a harness starts
measuring itself. The next change to this pack should be made for a reason, and this
number re-read afterwards — not the other way round.

---

## Can a host agent direct a film through our tools?

**2026-12-11 · host agent (Claude Code) · the same 20 utterances, the same 14-shot film,
the same predicates as round three · `scripts/experiments/host-ops-eval.ts`**

The question is NOT "is a frontier model better than a 7B". It is whether the tool
surface permits a competent answer at all. If a good model with these tools cannot do
the job, the tools are wrong and no model rescues them — and a local number read before
that is a number about the wrong thing.

| | round 3 (qwen2.5:7b) | host |
|---|---|---|
| usable | 17/20 (85%) | **19/20 (95%)** |
| illegal ops | some | **0** |
| asked a question | 2 | 4 |

**Read this as "the surface permits a competent answer", not as a model comparison.**
The answers were written by the same host that wrote the harness, so they are not blind.
The SCORING is objective — `checkOp` and round three's predicates, unchanged — but a
fair comparison needs the host answering without having seen the predicates.

**The one failure is a corpus bug, not an answer.** "let the rain shot breathe" was
answered with a question, because this film is about Mallory and Irvine on Everest and
has no rain shot. Predicate 19 requires `ops.length > 0`, so the only honest answer is
scored wrong — and a point was available in round three for inventing a shot that does
not exist. Fix the predicate before the next round, and treat round three's 85% as
85% ± that one case.

**What it unblocks.** S3. The surface is answerable: every op the twenty utterances
needed was expressible in five verbs, nothing was refused by `checkOp`, and the three
genuinely ambiguous utterances had a question available as a first-class answer.

**What it found that no measurement here can see.** The film is 14 shots, and four
pairs of them say the same thing twice:

| | |
|---|---|
| shots 3 and 10 | 88% identical — Odell seeing two figures |
| shots 5 and 12 | 96% identical — Mallory's body found in 1999 |
| shots 6 and 13 | 71% identical — the Vest Pocket Kodak |
| shots 7 and 14 | 83% identical — whether they reached the summit |

Half the second act repeats the first. `check_film` reports 18 findings on this film
and not one of them is this, because every rule it has measures timing. A
`repeats_itself` rule is pure arithmetic over the caption text — the measurement above
is six lines of difflib — and it is the largest single quality fault anyone has found
in a film from this pipeline. It is also, unlike pacing, something a reader notices
immediately.

---

## Does a long prompt reach the model whole?

**2026-12-11 · qwen2.5:7b-instruct · Ollama 0.40.17 · `scripts/experiments/context-window.ts`**

A passphrase at the very top of the prompt, filler, then "what was the passphrase?" at
the bottom. A model that can see the word always wins, so this measures the window and
nothing else.

| prompt | with no `num_ctx` | tokens evaluated |
|---|---|---|
| ~200 tokens | sees it | 201 |
| ~1.4k | sees it | 1416 |
| ~2.9k | sees it | 2863 |
| ~5k | **lost it** | 2050 |
| ~11k | **lost it** | 2050 |
| ~11k with `num_ctx: 32768` | sees it | 11599 |

The daemon drops the FRONT of an over-long prompt, silently: no error, no log line, and
a confident answer assembled from the middle. Every instruction we write sits at the top
of the prompt, so the first thing a long prompt loses is the rules it is judged by.

**What it did not invalidate.** The largest prompt this repo has ever sent, read from
`llm_calls`, is ~1.1k tokens (a `section` call). Round three of the ops eval is smaller
still — its whole source file is 9.2k characters including the code. So nothing shipped
was ever truncated, and the 85% stands. The bug was latent, and would have fired on the
first director prompt, which carries a shot catalogue plus craft rules plus examples.

`NUM_CTX = 16384` is now stated on every call, like `keep_alive`. Not 32768: KV cache is
real memory at roughly 56 KB per token for this model, and the Governor believes the
4.8 GB the provider declares.

---

## How to add a row

For an agent or a corpus (`bun run bench` was never built):

1. `bun run eval <corpus> --caller oracle` — must be 100 %, or the corpus is the bug
2. `bun run eval <corpus> --repeat 5` — the spread before
3. Make the change
4. `bun run eval <corpus> --repeat 5 --change "<what>"` — prints the row and the verdict
5. Paste the row; `--accept` if it is the new baseline. If kept and it changes a default, write an ADR.

## Can a local 7B turn a vague instruction into a correct edit?

**2026-12-07 · qwen2.5:7b-instruct · 20 vague utterances against a real 11-shot timeline ·
`scripts/experiments/agent-ops-eval.ts`**

The question the whole agent plan rests on. Not "can a model emit JSON" — it can, the
output was enum-constrained — but "does what it emits mean the right edit".

| Measure | Result |
|---|---|
| shaped and valid | 8/20 (40%) |
| **usable** | **6/20 (30%)** |
| average per turn | 7.7s |

Usable means every op in the set passed `checkOp` *and* the set was a plausible reading
of the sentence.

> **This conclusion was wrong. See round three below: the same model, the same corpus
> and a better instruction scores 85%.** The paragraph that stood here said "an agent
> is a clarifier, not an editor" — it was measuring the prompt, not the model. Left in
> place because the mistake is the point.

What failed is more useful than the number. The model answered **"make it punchier" with
eleven ops — one per shot — and none of them valid**. Same for "tighten the opening",
"more dynamic overall", "cut it down". Given a vague global instruction it does not
reason about which shots to touch; it touches all of them, and a shotgun is wrong even
when a pellet lands. Every failure of that shape also cost 10–16 seconds.

What worked: utterances that name one shot ("give the first shot more room", "the last
shot is too short", "let the rain shot breathe"), and single global changes with an
obvious direction ("slow everything down", "this feels like slides"). Those are also the
cheap ones — 1.3–2.6s versus 10–16s for the failures, because short answers are short.

Three caveats, in the order they should be tested:

1. **This measures one prompt and one schema, not the model's ceiling.** Capping the op
   count at three would have turned several shotguns into something checkable.
2. **Letting it ask instead of guess was not offered.** "Which part drags?" is a correct
   answer to "the middle drags" and the schema had no way to say it.
3. 7.7s average is already too slow for a chat box, and the failures are the slow ones.

`src/shared/intent.ts` routes 36/36 of the utterances it accepts deterministically, in
microseconds, and declines the rest. The evidence says keep that as the first pass.


### Round two: 15%, worse, and instructive

**Same model, same corpus. Three changes: the narration floor given in the catalogue,
ops capped at three, and a way to ask a question.**

| | round one | round two |
|---|---|---|
| usable | 30% | **15%** |
| avg per turn | 7.7s | 1.4s |
| asked instead | n/a | 3 |

The instruction said: "if the instruction does not tell you WHICH shots to change, do
not guess — return no ops and ask". The model obeyed, and applied it to everything.
**Sixteen of twenty came back with zero ops and no question**, because `{"ops": []}`
satisfied the schema. "Slow everything down" did nothing. "Turn the narration down a
bit" did nothing. The average turn fell to 1.4s, which is what doing nothing costs.

A rule written to stop a shotgun produced paralysis. Writing a better instruction by
hand, with care, made the system twice as bad.

### Round three: 85%

**Two changes from round two, and nothing else.** Doing nothing was made inexpressible
— either at least one op or a question, said in the prompt and in both field
descriptions. And four worked examples were added: three showing a global instruction
becoming two or three ops on the shots that matter, one showing a genuinely ambiguous
instruction becoming a question. Zero-shot was the lever nobody had pulled.

| | round one | round two | **round three** |
|---|---|---|---|
| shaped and valid | 40% | 20% | **90%** |
| **usable** | 30% | 15% | **85%** |
| avg per turn | 7.7s | 1.4s | **2.3s** |
| asked instead | n/a | 3 | 2 |

Seventeen of twenty usable. "Make it punchier" still fails, which is honest — it means
shorten, and the vocabulary cannot. The two questions it asked were the right two:
*"Which shot feels the dullest to you?"* and *"Which shot feels weakest to you?"*

**So a local 7B can turn a vague instruction into a correct edit, and the editor agent
is viable.** What it could not do was read the mind of whoever wrote the prompt. Three
rounds of the same model and the same twenty sentences produced 30%, 15% and 85%; the
only variable was the instruction, and the person who wrote all three instructions was
confidently wrong twice.

That is the argument for the eval harness in `docs/plans/01-agents.md`, not as
ceremony but as the only thing standing between a prompt edit and a silent regression.
An agent whose pack changes without re-running its corpus should fail the build.

Three harnesses are kept, `agent-ops-eval.ts` through `agent-ops-eval3.ts`, because a
result is only meaningful against the one before it.

## Does a rendered file match the film that was asked for? (plan 07 S2, `render-verify`)

`bun run scripts/experiments/render-verify.ts` — 8 seeded broken renders (2 s and 1 s
short, 25 and 24 fps for 30, a silent track, no audio stream, the last 30 % of the bytes
cut off, 640×360 for 320×180) and 4 good ones, all built from lavfi sources in ~6 s.
Exact (no model), so it also runs as a test inside `bun run check`.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | render-verify (8 broken + 4 good) | none (exact) | `verify_render`: expectation fixed from the Timeline; full decode; three seeks | 1/8 caught, 0/4 false (`probe_video` flags only the silent track; `check_film` reads the Timeline, identical for good and broken) | **8/8 caught, 0/4 false** · 5.7 s wall | gate met (8/8, 0/4) | no frame compared to its shot; caption legibility (S3); A/V sync; duration tolerance 250 ms is ours, set from AAC priming, not measured on real renders |

The cut tail is the case that matters: ffprobe reads the header written up front and
reports the full four seconds, so `probe_video` calls it a good file. Only decoding it
end to end (6 errors) and seeking past the cut (no frame at 3.0 s) shows the loss.

## Can the harness see what the page draws? (plan 07 S3, `pixels`)

`bun run scripts/experiments/pixels.ts` — 20 compositions with one seeded fault (four
each: clipped caption, text off frame, text over text, low contrast, blank shot) and 10
clean, 640×360, two shots, built and audited in Chrome in ~85 s. A fault is caught when
its rule is reported above `info` (held across ≥ 2 samples); a false alarm is anything
above `info` on a clean film.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | pixels (20 + 10) | none (exact) | today's check (Timeline only) | — | 0/20 caught; it flags all 10 clean films too (`film_silent`, `last_line_short`: no audio track, a short last line — true of the fixtures, and unrelated to the seeds) | baseline | it never opens the page |
| 2026-12-12 | pixels, run 1 | none | in-page audit, `check_film --source pixels` | 0/20 | 13/20, 0/10 false · 82 s | miss | five misses were corpus bugs: GSAP writes `color`/`opacity` inline, so seeds without `!important` were never drawn; the line grouper split two "too long" captions into lines that fit. Two were a tool gap: contrast was judged on the first word's colour (often the lit, white one) |
| 2026-12-12 | pixels, run 2 | none | seeds that draw their fault; a line judged by its least legible colour | 13/20 | **18/20, 0/10 false** · 86 s | gate met (≥ 18/20, 0/10) | `clip-nowrap`: the seeded line probably fits at 44 px (seed, not verified); `contrast-mid-image`: the backdrop is measured with the vignette over it, so the dimmed words may truly clear 3:1 (not verified). Contrast is against the MEAN backdrop, not its worst patch; reading time on what is drawn is not built |

Not run in `bun run check`: 85 s is not "seconds" (E7). `test/shared/pixel-check.test.ts`
holds the clipping and persistence rules there instead.

## Does IR v2 change any existing film? (`ir-compat`, plan 07 S4)

2026-12-12 · corpus `ir-compat` · model: none (exact, no model) · change: Timeline IR v2
(ADR 0017) · before: — · after: **100 %** · verdict: **gate met** · remaining: below.

| measured | result |
|---|---|
| demo fixture, mock profile: compose `artifactId` before → after | `c72656c8…ea3b` → **identical** (pinned in `test/stages/compose-compat.test.ts`, captured twice on 762f7e5 before any change) |
| demo fixture: hash of the emitted timeline before → after | `b44511d0…4511` → **identical** |
| compose artifacts in every local manifest (`ai-video-studio` 4; worktrees `s1-eval`, `s23-see`, `s4-ir` 0) that parse as the union | **4/4**, all v1 |
| …whose `upgrade()` needs nothing (`requirements` empty) | **4/4** |
| …that round-trip exactly, `downgrade(upgrade(t))` deep-equal to `t` | **4/4** |

Measured by a one-off script over each `artifacts/manifest.db` opened read-only; not
kept, because the demo half is a test in `bun run check` and the manifest half depends
on what this machine happens to hold.

**What this does not establish.** Four artifacts is the whole local population, not a
sample of the films people will make. The cache key of `render` DID move for existing
still films: `ffmpeg/kenburns` (1.3.0), `browser/hyperframes` (1.3.0) and `mock/render`
(1.1.0) bumped their versions because their logic changed even where their output for v1
did not — the repo's rule, and a re-render of an unchanged still film is the price. That
the v1 page `browser/hyperframes` builds is unchanged is covered by the existing
composition tests passing unedited, not by a frame-hash comparison of a real render. No
film emits v2 yet: v2's renderer tests run on hand-built films.

## Does footage render frame-exact? (`footage`, plan 07 S6)

2026-12-12 · corpus `footage` · model: none (exact, no model) · change: video elements
drawn from ffmpeg-extracted frames (`browser/hyperframes` 2.0.0, ADR 0023) · before:
Chrome's own `<video>` seek · after: **780/780 identical, 780/780 right frame, audio 0.00
frames** · verdict: **gate met** · remaining: below.

Corpus: five **synthetic** clips made by `scripts/experiments/footage-clips.ts`, not phone
footage — 30 fps, 60 fps, variable rate (every third frame 10 ms late), rotated 90°
(display matrix), and one keyframe in 10 s. Each frame paints its own index as a colour
(three base-16 digits), and a 1 kHz tone starts at 1.000 s. A film at 30 fps.

**Baseline first** (`scripts/experiments/footage-native.ts`): a `<video>` in the same
headless Chrome, `currentTime = n/30`, awaited on `seeked`, two page loads.

| clip | identical across loads | right frame at `n/fps` | worst | right at `n/fps + 1 ms` | ms/seek |
|---|---|---|---|---|---|
| cfr30 | 117/117 | 79/117 | 1 | 117/117 | 23–51 |
| cfr60 | 117/117 | 82/117 | 1 | 117/117 | 28–50 |
| vfr | 117/117 | 117/117 | 0 | 117/117 | 33–35 |
| rotated | 117/117 | 79/117 | 1 | 117/117 | 33–35 |
| sparse | 297/297 | 195/297 | 1 | 297/297 | 52–82 |

**Extracted frames** (`scripts/experiments/footage.ts`): each clip a footage project
(`--profile footage`) rendered twice from empty artifact stores at 640×360, scored by
`avs diff`, by reading each output frame's colour back to its source frame, and by the
tone's onset in the output against its onset in the source (`silencedetect`).

| clip | identical across renders | right frame | tone offset | s/s |
|---|---|---|---|---|
| cfr30 | 120/120 | 120/120 | 0.00 frames | 1.96 |
| cfr60 | 120/120 | 120/120 | 0.00 | 1.07 |
| vfr | 120/120 | 120/120 | 0.00 | 1.56 |
| rotated | 120/120 | 120/120 | 0.00 | 1.42 |
| sparse | 300/300 | 300/300 | 0.00 | 1.27 |

Plan §8's cost test, one 10 s 1080p clip (testsrc2): **1.7 s/s** (first run) and **4.6
s/s** (second) at `scale` 1; 1.5 and 4.5 at 0.5 — the spread is the machine (other
worktrees' checks and a FLUX render were sharing it), not the scale, so the s/s figures
above are one run each and only good to that factor. Extraction took 1.5–4.5 s of it.
Scratch: **36 MB** at scale 1 (120 KB a frame, not the 300 KB the plan estimated), 13 MB at 0.5.

**What this does not establish.** The baseline is better than the plan assumed: Chrome's
seek repeated exactly across loads, and nudged 1 ms past the frame boundary it was right on
every frame here; at exactly `n/fps` it showed the previous frame on a third of them. So
these five clips do not prove extraction necessary. It was kept because it takes the
browser's media stack — hardware decode, codec support, Chrome version — out of the
determinism guarantee at a measured cost of milliseconds a frame; native-plus-nudge is the
measured fallback if scratch or extraction time ever binds. (An HEVC `.mov`, an iPhone's
default, played in this Chrome; that was checked, not assumed.) Synthetic flat colours are
the easiest content for JPEG and h264: real phone footage was not run. A first run of this
corpus reported "256 frames off" on the 10 s clip in both arms — the index colour had two
digits and wrapped at 256; fixed in the corpus, not in the renderer.

## Does a drawn narrator's mouth keep time with the voice? (`character`, plan 07 S11)

`bun run scripts/experiments/character.ts [--rhubarb <bin>] [--browser]` — 20 real
Kokoro sentences with the Whisper timings the pipeline had for them (`evals/character/`).
A sentence passes when the mouth's best alignment with the audio's loudness is within 2
frames AND the median distance from each voiced onset to a mouth opening is ≤ 2 frames
(30 fps). Gestures: each of the seven cued at frame 30 in Chrome; the first frame any
part leaves its rest, and one frame rendered twice by different seek paths. No model.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | character (20), corpus v1 | none (exact) | `envelope/rms`, stt word gate on | — (none: nothing drew a mouth) | 18/20 · 4.6 s | corpus bug | both misses (s10, s12) were second halves of split clips whose straddling word the builder gave only to the first half, so the gate shut a speaking mouth |
| 2026-12-12 | character (20) | none | builder: a straddling word belongs to both halves | 18/20 | **20/20**; xcorr 0 on 19, +1 on 1; onset median 0–1 | **gate met** (≥ 18/20) | the envelope reads loudness, so xcorr is near-true by construction; onset is the informative half |
| 2026-12-12 | character (20) | none | ablation: loudness only, no word gate | 20/20 | 20/20 (onset 0 on 3 more sentences) | no change | the gate did not cost a pass once the corpus was right; kept, because it is what shuts the jaw on breaths a real voice has and Kokoro mostly does not |
| 2026-12-12 | character (20) | none | `rhubarb` 1.14.0 macOS release (MIT), PocketSphinx, with the dialog text | 20/20 | **0/20 ran**: the release is x86_64 only, and under Rosetta 2 on this M4 it segfaults (exit 139) in recognition on 20/20; 6.7 MB RSS before the crash | **not shipped** | needs an arm64 build from source (CMake + Boost), not attempted; the mapping (X/A→0, B/F/G→1, C/E/H→2, D→3) is in the script, ready |
| 2026-12-12 | character, gestures (7) | none | SVG rig `pip`, keys eased by GSAP with per-part lag | — | **7/7 start at +1 frame** of their cue (gate ±3); **7/7 frame identical twice** · 60 s | **gate met** | onset is the first frame a part moves (frame 30 is progress 0); "reads as the gesture" is not measured, only looked at |

Also in `bun run check`: `test/scripts/character-corpus.test.ts` (envelope ≥ 18/20),
`test/shared/composition-character.test.ts` (rig and Lottie frame n byte-identical
however reached; mouth shape and gesture by time), `test/shared/mouth-track.test.ts`.

## Can we measure a person in real footage? (`track`, plan 07 S12)

`bun run scripts/experiments/track.ts [--only <provider>] [--fps 15]` — every analysis
provider over `evals/track/` (seven clips: six CC BY-SA / public domain, one generated;
ten slots awaiting the owner's clips, §10 Q2; see `evals/track/README.md`). No language
model. Gates (§S12): fingertip ≤ 2 % of width, matte IoU ≥ 0.90, ≤ 2× real time; the
default is whichever wins. **No fingertip or mask labels exist yet**, so accuracy is not
measured: what is measured is the share of frames found, false finds on the empty clip,
speed, memory, matte stability (IoU of each frame with the next — not accuracy) and cuts
against cuts checked by eye. Speeds are seconds of analysis per second of footage, wall
clock, on a machine **shared with four other builders' evals (load average 35–43)**, so
they are upper bounds; `wave` carries the model load in its figure.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | track (7) | `mediapipe/tasks` 1.0.0, 15 fps, 720p | hands + pose | — (nothing measured footage) | hands on 100 / 90 / 70 / 46 % of frames (wave, nsl-who, nsl-tomorrow, nsl-believe), 72 % held-camera, **0 % juggling** (small, far person); **0 false hands** on no-person; 1.0–2.8 s/s; load 1.9 s; 0.31–0.35 GB | speed gate **missed under load** on 3/7 (wave 2.8 incl. load, nsl-who 2.4, held-camera 2.3); accuracy **not measured** | fingertip error needs labels; rerun speed on a quiet machine (pending row below) |
| 2026-12-12 | track (7) | `mediapipe/selfie` 1.0.0, 15 fps | person matte, per frame | — | person on 100 % of frames of the six with one (juggling 88 %), **0 % on no-person**; stability 0.94–0.98, **0.56 juggling**; 0.48–1.22 s/s; load 1.1 s; 0.30 GB | speed gate **met**; IoU **not measured** | IoU needs mask labels |
| 2026-12-12 | track (7) | `sam2/tiny` **1.0.0**, 15 fps, MPS | person matte, prompted once from the pose, propagated | selfie above | stability 0.94–0.98 (juggling 0.95); **31–39 s/s**; load 5.6 s; **4.37 GB** peak; and **a person on 100 % of no-person's frames** (4 % of each): the pose model fired on one test-pattern frame of 60 (visibility 0.9) and SAM spread it | speed gate **missed ×15–20**; **guessed a person** | fixed in 1.1.0 (a pose must hold 3 sampled frames to prompt; `test/providers/matte-sam2-tiny.test.ts`); so `track` routes `mediapipe/selfie` first, `sam2/tiny` second (`profiles/track.yaml`) |
| 2026-12-12 | track (7) | `pyscenedetect/content` 1.0.0 vs `ffmpeg/scene` 1.0.0 | cuts | — | held-camera's one cut (2500 ms, checked by eye): **found** by PySceneDetect, **missed** by ffmpeg (threshold 0.3); no false cut on 6 one-shot clips by either; 0.04–0.50 s/s | `pyscenedetect/content` is the default, ffmpeg the fallback | one labelled cut is n = 1; the owner's pan and walk clips are the real test |
| — | track (7) | `sam2/tiny` 1.1.0 | the steady prompt | 1.0.0 row above | **pending — batch eval** | — | `until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap "rmdir ~/Lab/avs-wt/.heavy-lock" EXIT; bun run scripts/experiments/track.ts --only sam2/tiny` — expect no-person 0 %, others unchanged |
| — | track (7) | `mediapipe/tasks`, `mediapipe/selfie`, `pyscenedetect/content`, `ffmpeg/scene` | speed on a quiet machine, and selfie∩sam2 agreement | rows above (load 35–43) | **pending — batch eval** | — | the same lock line, once per provider: `bun run scripts/experiments/track.ts --only mediapipe/tasks`, `--only mediapipe/selfie`, `--only pyscenedetect/content`, `--only ffmpeg/scene` (each keeps the others' rows in `evals/track/latest.json`; agreement is read from the saved masks once both mattes have run) |
| — | track (7 + 10 owner) | all | fingertip ≤ 2 %, IoU ≥ 0.90 | not measured | **pending — labels** (owner's clips, §10 Q2; `evals/track/label.html`) | — | after labelling, the five commands above; the scorer is tested without a model (`test/scripts/track-score.test.ts`) |
