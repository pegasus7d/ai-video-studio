# Experiments

One row per thing tried. **Including failures** — the point is that a future agent does not
re-discover them. Required before changing a default in `profiles/base.yaml`.

| Date | Hypothesis | Change | Bench delta | Verdict | ADR |
|---|---|---|---|---|---|
| 2026-12-28 | Apple's own Vision can frame a wide animated film for an upright Short | faces and people found at three frames a shot, a window per shot (`windowFor`); 36 mid-shot frames of one episode against windows chosen by hand, then three whole Shorts | the main face found in most shots and close to the hand framing; not found upside down. In the finished Shorts a face is whole in 31 of 34, 29 of 31 and 21 of 22 seconds. No model to download; 48 to 113 s a Short on a shared Mac | **Kept.** A window that pans with two people cut one of them off, so with more than one it stands still. | 0057 |
| 2026-12-28 | A film's cuts can be found from its picture, without its timeline | ffmpeg `scene` at 0.12 on three scenes whose cuts are known | 46 of 47 found, 2 that are not cuts | **Kept.** An extra cut only starts a new window. | 0057 |
| 2026-12-27 | Matching a clip's colours to another shot of the same place makes joined clips look more alike | mean and spread per channel (`colourMatch`), half strength; also only the hues both clips share, once and repeated; five H3 clips of one hall, and the same with four known casts | the same objects (tee, hoodie, shorts, mat, wall) in two clips, levels of 255 apart: 8.4 as they are, 9.1 matched, 8.1 by shared hues. With a cast added, the best method took off about 27 to 46 % of it (warm 11.7 -> 8.5, bright 18.0 -> 9.8), and moved a clip that had none by 5.5. | **Not built.** The clips already match; what differs is the framing, and the match corrects that. Same place is easy to tell (4x4x4 colour histogram overlap 0.65-0.83 in the hall, at most 0.28 against New York). | — |
| 2026-12-27 | Joined clips can be captioned from the words each clip already has | `cuesOf`: a word moves with its clip's sound through trim, reorder and cut; a clip whose picture shows two of its own words is left alone (six frames, one OCR pass) | two talking clips swapped and trimmed in the chat, the film transcribed again: 15 of 17 words within 20 ms of their caption, two beside pauses 140 and 160 ms off. The Spider-Man clip a person sent has burned captions, and is found. | **Kept.** | — |
| 2026-12-27 | An H3 shot can go on from the end of another one, with the cast still seen as references, in sd.cpp | the last 22 frames and their sound pinned at output frame 0 beside three pictures (`scripts/h3/continue.dgl`), ref2va Q4 with the 8-step turbo LoRA, 141 frames at 480x832, seed 42 | the pinned frames come back at SSIM 0.977; first new frame against the clip's last 0.736 (RGB), or 0.805 in the joined file, where neighbours in the clip's last second give 0.81 to 0.95 (he is bouncing). 1446 s on a T4, 1.44 units with setup and a 39-frame trial | **The join holds.** Asked for one pan from Pim to Juno, it snaps to her in one frame after 1.3 s: a long camera move to somebody out of the picture is not a safe ask. One take only. | — |
| 2026-12-27 | Whisper's own two limits tell invented words from said ones | transcripts of supplied clips drop a segment with `avg_logprob` under -1 or `compression_ratio` over 2.4 (`was_said`) | three talking clips: -0.14 to -0.52 and 0.67 to 1.40; seven of eight wordless H3 shots with words: -1.6 to -3.1, or 2.4 up to 13.4 ("And the And the"). The eighth (reel-3: "Hey, you want? Cue!", -0.68) passes; it may be a voice. | **Kept.** Not proof against a confident invention: see "Thank you." at -0.19 over a drone, below. | — |
| 2026-12-27 | Music under joined clips should step back for words, not for loud sounds | the spoken spans ride on the music track (`duck`), -6 dB there; the sidechain stays for narrated films. The bed 10 dB higher than under narration, because clips are evened to -14 LUFS | Juno and Spider-Man clips, `scripts/check-music.sh`: 5.0 dB lower in words, 1.5 dB apart between loud and quiet wordless parts, 12.3 dB under the clips' own sound; 42 of 42 words read the same | **Kept.** The bed is `ffmpeg/bed`, a synthesised drone: ACE-Step needs 13 GB and its weights are not on this machine. | — |
| 2026-12-27 | Joined clips can play through a crossfade, picture and sound, and a voice can come before its picture | shots overlap by the transition (ADR 0046); `scripts/check-join.sh` on two real clips a person sent | mid-fade against both clips as they are then: SSIM 0.980 (0.885 with the first held still); -17.6 dB through the fade, no hole; 0.5 LU between the clips, was 3.4. Same after a trim and a reorder in the chat. line-own + line-tts: 10.3 s joined, 3.6 s with the dead air off, the second voice heard before its picture | **Kept.** The first three "real clip" joins in this chat were ffmpeg test patterns under the clips' names; only the check on the clips' own frames would have said so. | 0046 |
| 2026-12-27 | Dead time at the ends of an H3 clip can be found without a model | spoken: `speechSpan` where it meets the transcript, 0.3 s each side; not spoken: `freezedetect=n=0.0005` AND `silencedetect=n=-50dB` | line-own speaks at 2.84 s, line-tts at 3.32 s of 5.17: 2.5 and 3.0 s of waiting go. Reels 1 to 3 and the two joined clips: nothing called dead. 0.3 to 0.8 s a clip | **Kept, on request only.** A person waiting never stands still enough for `freezedetect` (YDIF 0.13 at the least), so a spoken clip goes by its words, not its picture. | — |
| 2026-12-27 | One constant gain per clip is enough to join H3 reels at one level | `Measured.lufs` at ingest, `clipGain` to -14 LUFS, boost at most 10 dB | reel-1, 2, 3: -16.7, -18.8, -12.2 LUFS (6.6 LU apart) -> -14.1, -14.9, -14.0 (0.9 apart), through the film's own limiter | **Kept.** reel-2 loses 0.9 to the limiter: its peaks stand high over its speech. | — |
| 2026-12-27 | Clips joined from the chat should be drawn on the format's 30 fps canvas | the canvas takes the clips' own rate when they agree (`atClipRate`) | two synthetic 24 fps clips (ffmpeg test patterns), 27.8 s: 5.5 min of extraction in a 7 min render -> 2.9 s in a 52 s run (the first shared the Mac with two other jobs, so the ratio is rough) | **False.** 24 into 30 is not a whole step, so ffmpeg invented every frame between; at 24 every frame is a real one. | — |
| 2026-12-27 | qwen2.5:7b can be left to read "trim the first clip to 5 seconds" | `clip-intent.ts` reads it when it names one clip | it staged edge `start`, toMs 5000: the last 2.3 s kept, not the first 5 | **False.** It is arithmetic, so code does it. | — |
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

**2026-12-11 · qwen2.5:7b-instruct · Ollama 0.40.17 · `context-window.ts` (script removed 2026-12-26, see git history)**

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
`agent-ops-eval.ts` (script removed 2026-12-26, see git history)**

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

`render-verify.ts` (script removed 2026-12-26, see git history) — 8 seeded broken renders (2 s and 1 s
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

`pixels.ts` (script removed 2026-12-26, see git history) — 20 compositions with one seeded fault (four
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

Corpus: five **synthetic** clips made by `footage-clips.ts` (script removed 2026-12-26, see git history), not phone
footage — 30 fps, 60 fps, variable rate (every third frame 10 ms late), rotated 90°
(display matrix), and one keyframe in 10 s. Each frame paints its own index as a colour
(three base-16 digits), and a 1 kHz tone starts at 1.000 s. A film at 30 fps.

**Baseline first** (`footage-native.ts` (script removed 2026-12-26, see git history)): a `<video>` in the same
headless Chrome, `currentTime = n/30`, awaited on `seeked`, two page loads.

| clip | identical across loads | right frame at `n/fps` | worst | right at `n/fps + 1 ms` | ms/seek |
|---|---|---|---|---|---|
| cfr30 | 117/117 | 79/117 | 1 | 117/117 | 23–51 |
| cfr60 | 117/117 | 82/117 | 1 | 117/117 | 28–50 |
| vfr | 117/117 | 117/117 | 0 | 117/117 | 33–35 |
| rotated | 117/117 | 79/117 | 1 | 117/117 | 33–35 |
| sparse | 297/297 | 195/297 | 1 | 297/297 | 52–82 |

**Extracted frames** (`footage.ts` (script removed 2026-12-26, see git history)): each clip a footage project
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

## Can a 7B edit footage across clips from a sentence? (`clip-edit`, plan 07 S7)

Corpus `evals/clip-edit/`: thirty instructions over one footage film of three clips — a
talking intro (14 s), a beach clip with a long pause (20 s), a silent drone shot (12 s) —
with hand-written word timings (no Whisper in the loop). Each case is a predicate over the
FILM the staged ops make, plus the clips it is about: a staged change to any other clip is
`collateral` and fails the case even when its predicate holds. Three cases are vague or
impossible ("make it better", "add some music under it"); a question passes them.

**Baseline by construction: 0/30.** Before S7 a footage film could not be edited at all:
`EditOp` had no clip verb, and `read_timeline`, `check_film` and the chat refused the film.

**Oracle first: 30/30** (`bun run eval clip-edit --caller oracle`, and a test in `check`).
The predicates discriminate: answering every case with a question scores 3/30, and giving
each case the next case's answer scores 3/30, with every failure named (refused, collateral,
wrong-target).

| date | corpus | model | change | before (min/med/max) | after | verdict |
|---|---|---|---|---|---|---|
| 2026-12-12 | clip-edit | qwen2.5:7b-instruct | first baseline: the cutter pack, clip schema, preserve-set gate; listing without file names | — | 15/15/16 | gate missed (median ≥ 21, min ≥ 18) |
| 2026-12-12 | clip-edit | qwen2.5:7b-instruct | listing names each clip's file (`ffmpeg/probe` 1.1.0 records it) | 15/15/16 | **22/23/23** | score gate met (median ≥ 21, min ≥ 18); collateral 5 and refused 5 over 25 runs, not 0 — **missed** |

Baseline failures over five runs: collateral 35 · wrong-target 20 · asked-when-clear 10 ·
refused 8. Ten of run 1's fifteen misses name a clip by what is in it — "the drone shot",
"the beach clip" — and the listing showed `clip-0002 … no sound` but not that it was
`drone.mp4`. A collateral here is mostly that: the op landed on the wrong clip. The
`collateral` count is therefore the wrong-clip rate as well as the shotgun rate; the
preserve-set gate refuses it in the product only when the instruction names clips by
number or id.

**Does Whisper keep fillers?** (`whisper-fillers.ts` (script removed 2026-12-26, see git history)) Kokoro speaks ten
sentences carrying eleven fillers; `mlx_stt.py` (whisper-small) transcribes each twice.

| prompt | fillers kept | words |
|---|---|---|
| none | 9/11 | 86 |
| the provider's disfluent prompt (default) | 10/11 | 87 |

Both lost the one "Hmm". Synthetic speech, so an upper bound on phone audio.
**parakeet-mlx and silero-vad: not measured.** Neither is installed, and
`sidecars/.venv` is shared with the main checkout, so installing them from a slice branch
would change another checkout's environment. `cut_words silences` reads word gaps from the
transcript instead of a VAD.

**Owed (pending — batch eval).** Ablations, each behind `--give` and none with `--accept`,
so none moves the baseline. Run one at a time under the shared heavy lock.

| experiment | question | command | result |
|---|---|---|---|
| one pack vs two | does one merged editor+cutter pack (both op vocabularies) do as well as the cutter alone? | `bun run eval clip-edit --give one-pack --repeat 3` | pending — batch eval |
| tool hint | does naming the tool in the prompt change the score? | `bun run eval clip-edit --give tool --repeat 1` | pending — batch eval |
| target hint | how much is choosing the clip worth (the target is given)? | `bun run eval clip-edit --give target --repeat 1` | pending — batch eval |
| no examples | what do the pack's six examples buy? | `bun run eval clip-edit --give no-examples --repeat 1` | pending — batch eval |
| fillers on parakeet-mlx | does parakeet keep more fillers than Whisper (10/11)? | needs `parakeet-mlx` in the sidecar venv first, then a provider; not built | pending — batch eval |

With names, five runs fail on: wrong-target 16 · asked-when-clear 11 · refused 5 ·
collateral 5. What is left is counting and arithmetic, not naming: "move clip 1 to the end"
(1-based numbering against `clip-0000`), "cut the intro down to the first 5 seconds" and
"drop the last 4 seconds" (a source-time `toMs` the model must compute), "split in half and
put the drone in between" (two dependent ops), and two questions where the instruction was
clear.

Remaining: one three-clip film; instructions written by the builder, not by people;
`match_loudness` not built; scored on the Timeline, not on a render.

## Does a drawn narrator's mouth keep time with the voice? (`character`, plan 07 S11)

`character.ts [--rhubarb <bin>] [--browser]` (script removed 2026-12-26, see git history) — 20 real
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

Also in `bun run check`: `character-corpus.test.ts` (removed with its script 2026-12-26; envelope ≥ 18/20),
`test/shared/composition-character.test.ts` (rig and Lottie frame n byte-identical
however reached; mouth shape and gesture by time), `test/shared/mouth-track.test.ts`.

## Does a named block reach the screen, the same twice, without a fault? (`motion`, plan 07 S5)

`motion.ts` (script removed 2026-12-26, see git history) — ten briefs (opening title, chapter title, a
person, a place, one figure, a figure with decimals, a quotation, reasons, steps, a
comparison) over one three-shot film at 640×360 with captions. Each brief is answered by
a **hand-written op** (the oracle, plan 07 E9) that must pass `checkOp`, then folded and
composed through the real path (`foldLog` → `buildTimeline` → `withBlocks`) and drawn in
Chrome. *Deterministic*: every frame at 0.25 s steps across the block's window,
rendered twice, hash-equal. *P0*: `check_film --source pixels` findings at P0.
*On screen*: 0.6 s after the sync word starts, the brief's key text is visible and
wholly inside the frame. Baseline: the same films as stills with Ken Burns.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | motion (10) | none (oracle ops) | stills + Ken Burns, no block op | — | on screen **0/10** by construction (a still cannot draw a block); P0 0/10; any gating finding 0/10 | baseline | `nothing_new` / `monotone_seams` are still `info` (reserved in `rules.ts`), so the plan's baseline wording — "flagged on every film" — is not measurable yet |
| 2026-12-12 | motion, run 1 | none | six blocks, `overlay`/`title`, compose emits v2 | 0/10 on screen | checkOp accepts 10/10 · deterministic **9/10** · on screen 10/10 · P0 0/10 · P1 on 4/10 · 282 s | miss (deterministic) | `name a person` differed between two renders once; not reproduced in 28 further renders of that brief at load averages 40–76 (cause unknown; the corpus now prints which frames differ). P1s were real: lower-third detail and bar labels under the type floor (2.6 % of the short side); quote text over the captions; white captions on the white bar-chart card |
| 2026-12-12 | motion, run 2 | none | type ≥ 3.3 % of the short side; lower third and full-frame blocks out of the bottom 22 % (now a `blocks:check` rule) | P1 on 4/10 | deterministic **10/10** · on screen 10/10 · P0 0/10 · P1 on 2/10 · 540 s | P1 remain | the quote's 20 % “ glyph box overlapped its first line; bar labels #6b7280 measured 4.39:1 on the card |
| 2026-12-12 | motion, run 3 | none | quote: an accent rule instead of the glyph; labels #4b5563; quote and list centred above the band | P1 on 2/10 | deterministic 10/10 · on screen 10/10 · P0 0/10 · P1 on 1/10 · 585 s | regression on quote | the centring was done with padding on the `container-type: size` root, which shrinks every `cq` unit: the attribution fell to 9.27 px (floor 9.4) |
| 2026-12-12 | motion, run 4 | none | margins inside the block, never padding on its root | P1 on 1/10 | checkOp accepts **10/10** · deterministic **10/10** · on screen **10/10** · P0 **0/10** · any gating finding **0/10** · 260 s | **gate met** (100 % deterministic, P0 = 0, ≥ 9/10 on screen) | below |

**What this does not establish.** The ops are the oracle's, written by hand: how often
qwen2.5:7b picks the right block, sync word and values is not measured (the local
decision schema does not offer `overlay`/`title` yet, and b-eval owns Ollama). Ten briefs
over one film at one canvas (16:9, 640×360); vertical films and 1080p are untested.
Determinism is two renders on one machine; run 1's single differing frame is
unexplained. "On screen" checks the key text is visible and inside the frame 0.6 s after
its word, not that it reads well. Not run in `bun run check`: minutes, not seconds (E7);
`blocks:check` (two renders of each block's defaults, the caption band) is what `check`
enforces.

## Can a demo zoom, click and point where it should? (`demo` and `locate`, plan 07 S8)

Corpus `evals/demo/`: five fixture web apps drawn by us (`fixtures/apps/*.html`: invoices,
notes, analytics, mail, settings), captured by the `capture` code itself
(`scripts/demo-fixtures.ts`), so every click point and target box is measured, not typed.

**Geometry** (exact, no model; `test/scripts/demo-corpus.test.ts`, `bun run scripts/eval-demo.ts`):
15 captured clicks in five walkthroughs through the demo fold, narration timed at 170 wpm.

2026-12-12 · corpus `demo` · model: none · change: zoom scale per step (`scaleFor`: as far
as centring needs, 1.8–3x) · before: fixed 1.8x **1/15** within 2 % of centre · after:
**6/15** · sync error **0 ms** on 15/15 (gate ± 1 frame) · P0 **0** · every off-centre click
reported by `zoom_off_target`, no centred one · verdict: **gate missed** (≥ 90 % within 2 %).

The nine misses are sidebar items (x ≈ 6 %), header and toolbar buttons (y ≈ 4–20 %): a
zoom clamped to the screenshot cannot centre a target closer to an edge than 1/(2·scale),
whatever the scale up to 3x. The plan's 2 % gate, read as HyperFrames' "zoom centre within
2 % of target", assumes the camera may leave the screen. Not decided here, so not built:
inset the screen on a backdrop with padding and let the zoom overscan into it (the
Screen Studio look), or accept edge targets with a callout. Owner's call.

**Pixel findings (P0 = 0 on rendered demo films): not run.** The v2 builder draws blocks
only with S5 merged; the blocks were drawn on their own in Chrome instead
(`test/providers/demo-blocks.test.ts`: target within 2 % at the hold, the cursor tip on
its point at the click at 5 % of the frame, the frame identical on a repeat seek).

**Locate** (sampled; `bun run eval locate`): 25 text-labelled targets and 5 unlabelled
icons on the apps' first screens. Pass: a text target's point inside its captured box;
an icon answered with a question.

OCR first, which bounds everything after it (`ocr-variants.ts` (script removed 2026-12-26, see git history); a
target counts when a word read at confidence ≥ 50 has its centre in the target's box):

| preparation | text targets read |
|---|---|
| 2x, sparse text (psm 11) | 18/25 — every white-on-blue button lost, and the plain one beside it |
| 2x, auto (psm 3) | 21/25 |
| 3x, psm 11 | 19/25 |
| 2x grey / negative pass / threshold at 170 | 18/25, 18/25, 18/25 (psm 3: 21/25) |
| 2x, local-contrast difference | 4/25 – 14/25 |
| 2x, threshold, invert where a blurred copy is dark, σ 20 psm 11 / psm 3 | 23/25 / 22/25 |
| **2x, threshold, invert where dark, σ 12, psm 11 (adopted)** | **24/25** (misses `Share`) |

Chosen on this same corpus, so it is fitted to it; a corpus of real product screenshots
is the honest test. 1x was not usable at all (15 px UI text not read).

| caller | score of 30 | text targets | icons asked | guesses |
|---|---|---|---|---|
| oracle (hand answers through the same OCR list) | 29 | 24/25 | 5/5 | 0 |
| no model: a word the request names (`textPick`) | 25 | 21/25 | 4/5 | 4 |
| qwen2.5:7b-instruct, `agents/locator`, 3 runs | **26/26/26** | **21/25** | 5/5 | **1 a run** |

2026-12-12 · corpus `locate` · qwen2.5:7b-instruct · first measurement · after: 26/26/26 ·
verdict: first baseline · median 84 % of text targets (**gate ≥ 70 % met**); "a miss must be a
question, never a guess" **missed**: every run picked "Your" for "Sign out" in the mail
app. The three other misses are questions: `Share` (OCR never read it), `Version
history` and `Add widget` (on the list; the model asked). The oracle's one miss is the
OCR, not the corpus. Against the no-model baseline the 7B adds nothing on text targets
and removes three guesses — so the model earns its place on refusing, not on finding.
Remaining: fixture apps, not real products; first screens only; points are a word's
centre, not the control's.
---

## Does a loop that looks and repairs beat one decision per turn? (plan 07 S9)

**2026-12-12 · qwen2.5:7b-instruct · editor pack `cd085e64` (unchanged) · `bun run eval
<corpus> --with …` · five runs per row · machine load average 40–85 throughout (other
builders), so turn times are not comparable with earlier rows.**

Loop v2 (`src/core/agent-run.ts`, `agent-goal.ts`) adds four parts, measured one arm at a
time: **repair** fixes slips before `checkOp` (an id by its digits, seconds within 0.5 s of
the floor, a near-miss enum); **look** gives the turn a goal — P0 + P1 over the film with the
staged ops folded by compose's own fold — so a second staging is legal only after a look
whose measure fell, and a final gate takes off a change that added a P0; **bounce** sends a
question naming exactly one shot back once (S1's largest loss was `asked-when-clear`).
The oracle passes every arm: `edit` 20/20 through all three, `orchestrate` 20/20 through
loop v2 — and today's loop fails exactly its five multi-step tasks, by construction.

| date | corpus | model | change | before (min/med/max) | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | edit | qwen2.5:7b-instruct | `--with repair` | 15/15/16 | 14/15/16 | no change | one 14-shot film; 20 utterances; oracle not re-read by a person |
| 2026-12-12 | edit | qwen2.5:7b-instruct | `--with bounce` | 15/15/16 | 15/16/17 | no change | as above |
| 2026-12-12 | edit | qwen2.5:7b-instruct | `--with repair,look,bounce` | 15/15/16 | 13/14/15 | no change | as above |
| 2026-12-12 | edit | qwen2.5:7b-instruct | `--with repair,look` | 15/15/16 | 12/13/15 | no change | as above |
| 2026-12-12 | orchestrate | oracle | loop v2 (`--with repair,look,bounce`) | — | 20/20/20 | gate met (must be 100 %) | one film; shot edits only — clip tasks wait for S7 |
| 2026-12-12 | orchestrate | qwen2.5:7b-instruct | today's loop: first baseline (accepted, `evals/orchestrate/baseline.json`) | — | **3/4/4** of 20 | first baseline | one film; shot edits only; the measure is the timeline check, not pixels |
| 2026-12-12 | orchestrate | qwen2.5:7b-instruct | loop v2 (`--with repair,look,bounce`) | 3/4/4 | 2/3/5 | no change | as above |

**No arm clears the spread, on either corpus, so ADR 0024 is not written and the chat keeps
ADR 0016's one-decision turn** (plan 07 §4.5: "if neither clears the spread, the ADR is not
written and the loop stays"). What the loop does ship is the seam — `goal`, `look`, `repair`,
`vetAsk`, the final gate, the `plan` tool, `director: { pack, model }`, scoped references and
the `repaired`/`measure` columns — off by default, each one measurable by `--with`.

**What the numbers say, read with the failure counts.**

- *Repair has nothing to repair here.* `refused` was 0 in the S1 baseline and 0 with
  `--with repair`; qwen's misses on `edit` are choices, not slips. The arm is a no-op on this
  corpus, not a failure — a corpus with typed slips (S7's clip ids) is where it can be measured.
- *Bounce moves the loss, it does not remove it.* `asked-when-clear` 19 → 13, `wrong-target`
  5 → 8: the questions it sends back come back as edits on the wrong shot — the same thing S1's
  `--give tool` showed. The hedge was covering a pointing error. Median 15 → 16, max 17, min 15.
- *Look costs on `edit`.* 12/13/15 without bounce (`asked-when-clear` 26), 13/14/15 with it
  (`refused` 3: a final gate taking a change off, or the five-call budget spent — the eval
  does not say which). On explicit one-shot instructions the
  goal (fewer findings) is not what the person asked.
  An honest "slow everything down" adds P1 `move_imperceptible` findings; the final gate
  therefore only takes off a change that adds a **P0** (found by the oracle: gating on the
  total took a correct answer off).
- *Found by measurement and fixed before these rows:* a question after a staged change ended
  the turn as a bare question and dropped the change (the first `--with look` run scored 12/20;
  `test/core/agent-loop-v2.test.ts` now holds it; that run is discarded, not recorded).
- *`orchestrate` is pointing, not looping.* Multi-step tasks solved: 0 of 25 in both rows.
  Today's loop acts on most tasks but its changes rarely move the count (`wrong-target` 60);
  loop v2's looks then say "19 → 19" and the rule ends the turn — exactly when a retry would
  help. The rule protects against the four-chains trace (a test) but cannot help a model that
  does not know which levers move which finding: qwen keeps putting `zoomIn` on long shots,
  where no preset can clear `move_imperceptible` (the corpus header measures this).
- *What loop v2 did change: honesty.* Changes offered with no measure behind them: **78** over
  today's 100 turns, **0** over loop v2's — every v2 reply says what was measured before and
  after. Loop v2 never left a film with more P0s (the gate); 5 of 100 ended with more P1s (the
  gate allows that, by design). Today's loop never measures, so the same count is not known for it.

**Found on the way (not this slice's to fix):** `fixFor(move_imperceptible)` in
`src/shared/film-check/fixes.ts` returns `zoomIn`, which does not clear the finding on any shot
over ~7 s on this film — the presets' travel is fixed, so `MECHANICAL` overstates it.
*Fixed on `fix-zoom`:* the fix now sizes a `push` to the shot and canvas (cleared at 12–30 s on
1920×1080, 1080×1920, 1280×720 in `test/shared/fixes.test.ts`); past half the frame — ~47 s at
1920, ~31 s at 1280 — it offers no op rather than one that would not clear the finding.

`remaining`: one film; shot edits only (S7's clip verbs and `combine-two-clips` tasks wait);
the measure is the timeline check, not pixels; the next lever the numbers point at is telling
the model which ops move which finding (the pointing loss), not more loop.

## Does the turn stream every row, and does a reload replay the same turn? (plan 07 S10, `stream`)

**2026-12-12 · oracle measured; qwen rows owed to the batch eval (the owner stopped all heavy
runs before they started).**

`bun run eval stream` (`scripts/eval-stream.ts`) sends six edit utterances through
`direct()` against a temp manifest. It watches each turn over `GET /api/turns/:id/events` the
way the browser does, evicts the live turn, and replays it from `tool_calls`. A turn passes
only if every row was streamed, the replay deep-equals the stream, and each call's first event
arrived within 500 ms of the call starting. **Baseline, by construction:** the chat polled
every 400 ms, and the steps were held in memory only, so a reload lost them (0 % durable).

| date | corpus | model | change | before (min/med/max) | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | stream | oracle | turn SSE + `reply` row | — | 6/6; rows streamed 9/9; replay equal 6/6; first event median 10 ms, max 15 ms | gate met (must be 100 %) | the oracle gives no `why` (0/3 calls) |
| — | stream | qwen2.5:7b-instruct | turn SSE (runs with `--with why`) | — | **pending — batch eval**: `bun run eval stream` | — | gate: 100 % of rows, reload equal |
| — | edit | qwen2.5:7b-instruct | none: the spread before the `why` A/B, re-measured on the same load | S9 row 15/15/16 | **pending — batch eval**: `bun run eval edit --repeat 5` | — | — |
| — | edit | qwen2.5:7b-instruct | `--with why` (one sentence before each tool call) | the row above | **pending — batch eval**: `bun run eval edit --with why --repeat 5 --change "why before each tool call"` | — | risk row: `why` must not lower the usable rate |

**`why` stays behind a switch.** `decisionSchema(…, { why })` and `localModel({ why })` are off
by default. Only `eval --with why` turns them on. The chat director in
`src/api/run-director.ts` does not pass it, so live turns show no reason until the A/B clears.
To ship it, pass `why: true` there. The column, events and UI already handle a row with or
without one.

**assistant-ui trial, dropped.** `@assistant-ui/react` 0.15.40 (MIT) adds 91 packages and
59 MB to `node_modules`. A trial card bundled to 0.37 MB minified, 107,030 B gzipped (react
excluded). It needs the turn converted to its `ThreadMessageLike` inside its runtime provider,
and the row's look was still our own fallback component. Per plan §9 it is not taken.
`ui/src/components/turn-stream.tsx` is ~150 lines over the shadcn primitives already in `ui/`.

`remaining`: `why` is sent whole with each decision, not token by token. `TurnStream` does not
retry a dropped connection (it says so in the chat). The embedded run card is covered by unit
tests only. A real chat turn rendering a run card was not seen in a browser.
## Can we measure a person in real footage? (`track`, plan 07 S12)

`track.ts [--only <provider>] [--fps 15]` (script removed 2026-12-26, see git history) — every analysis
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
| — | track (7) | `sam2/tiny` 1.1.0 | the steady prompt | 1.0.0 row above | **pending — batch eval** | — | `until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap "rmdir ~/Lab/avs-wt/.heavy-lock" EXIT; track.ts --only sam2/tiny` (script removed 2026-12-26, see git history) — expect no-person 0 %, others unchanged |
| — | track (7) | `mediapipe/tasks`, `mediapipe/selfie`, `pyscenedetect/content`, `ffmpeg/scene` | speed on a quiet machine, and selfie∩sam2 agreement | rows above (load 35–43) | **pending — batch eval** | — | the same lock line, once per provider: `track.ts --only mediapipe/tasks` (script removed 2026-12-26, see git history), `--only mediapipe/selfie`, `--only pyscenedetect/content`, `--only ffmpeg/scene` (each keeps the others' rows in `evals/track/latest.json`; agreement is read from the saved masks once both mattes have run) |
| — | track (7 + 10 owner) | all | fingertip ≤ 2 %, IoU ≥ 0.90 | not measured | **pending — labels** (owner's clips, §10 Q2; `evals/track/label.html`) | — | after labelling, the five commands above; the scorer is tested without a model (`test/scripts/track-score.test.ts`) |

## Do effects react to the person, and does a re-style re-measure nothing? (`react`, plan 07 S13)

`star-particles`, placed with `effect` on a clip, baked from the clip's own hand track
(`src/shared/bake/particles.ts`) and drawn either side of the person's matte (ADR 0025).
Gates (§S13): fires within ±3 frames of a labelled reach on 5/5; the stars inside the
reach radius have left it 10 frames later; a re-style is a cache hit on every analysis
artifact. No language model. Measured by `react.ts` (script removed 2026-12-26, see git history) over
`evals/react/` (five of the `track` clips; **no reach labels yet**, see its README).

What is verified in `bun run check` (exact, no model): the bake is the same twice from a
seed and clears the radius in 10 frames on a synthetic reach (`test/shared/bake-particles.test.ts`);
behind stars under a full matte change no pixel, front ones do, in Chrome
(`test/providers/browser-matte.test.ts`); a re-style through a real pipeline run reuses
`ingest`, `landmarks` and `matte` and re-composes (`test/stages/compose-effects-run.test.ts`,
with the `mock-track` analysis providers — the keys are the stages', not the providers').

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| — | react (5) | `mediapipe/tasks` 1.0.0 → bake | `star-particles` defaults, placed at each reach `read_tracks` finds | none (nothing reacted) | **pending — batch eval** | — | `until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap "rmdir ~/Lab/avs-wt/.heavy-lock" EXIT; react.ts` (script removed 2026-12-26, see git history) (or `--reuse` after the `track` rows above have run, to read their tracks and load no model). Without labels it reports reaches found, fire time and the share that left; the ±3-frame gate needs `reachMs` in `evals/react/cases.json` |
| — | react (5) | — | a full render of one effect on a real clip, looked at | — | **pending — batch eval** | — | the same lock line, then `bun run src/cli/index.ts run <dir-with-video/> --profile track`, stage `{"op":"effect","block":"star-particles","clip":"clip-0000","fromMs":<a reach from read_tracks>,"seconds":3}` through `avs tool propose_edit`, render, and `avs diff` against the plain run: the stars must scatter at the reach and pass behind the person |


## Do the prompts fit any video, and does a film come out the length asked? (flow-fix, owner audit)

The owner read `avs trace --llm` for three runs — run_mxk9x4jd (rocket), run_mxk99ypo
(Romans), run_mxkait9n (sky, character, 9:16) — and found every prompt written for a history
documentary, a period paragraph with a Roman-aqueduct example sent to the rocket and the sky,
the narrator written into `imagePrompt` (FLUX drew fingers), a 16.5 s shot shipped with a P0,
a "1-minute" film of 39 s, and captions drawn across the narrator.

Kokoro's speaking rate, measured from those runs' `tts` artifacts (words ÷ `durationMs`):
23 w / 9.5 s, 33 w / 14.5 s, 24 w / 10.6 s, 17 w / 6.55 s → **2.3 words a second (~140 wpm)**.
That rate sets `ollama/qwen`'s `wordsPerMinute` default (140, was 150) and the beat splitter's
limit (19 words; 15 for the last beat, which also holds the 2 s tail).

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | 3 owner runs (arithmetic) | — | word target is a band, not a ceiling | rocket: 77 words for "1 minute" → 39 s (the prompt: "at most 75 words … a short section is correct") | `wordBudget(1, 140, 2)` = 140 (119–161), 70 a section; `fitToWords` trims at 161 | deterministic (`test/shared/word-budget.test.ts`) | whether qwen lands in the band: the run row below, then the pending row |
| 2026-12-12 | 3 owner runs (arithmetic) | — | a beat longer than a shot is split at its middle clause | Romans: 33 w → 14.5 s, P0; sky: last line 24 w → 12.6 s, P0 | every beat ≤ 19 words (≤ 15 last): ≤ 8.3 s spoken, ≤ 8.5 s + tail | deterministic (`test/stages/beats/overlong.test.ts`) | an asked image count becomes a floor where a beat would overrun |
| 2026-12-12 | sky, 1 min, `character`, 9:16 (run_flowfix_sky, stopped at the first image by the owner's halt) | qwen2.5:7b-instruct; `ollama/qwen` 1.6.0, `ollama/qwen-beats` 1.4.0 | generic prompts, period rule only with an era, words as a band, long beats split, no narrator in `imagePrompt` | run_mxkait9n (same brief): outline "a 1-minute narrated documentary", period paragraph sent with era "", 6 beats (11–24 words, last 24), "The narrator nods …" in an image prompt | era `""` → **no period paragraph** (0 matches for period/aqueduct/documentary in the beats system); outline "a 1-minute narrated video"; script **145 words** (band 119–161; ~62 s at 2.3 w/s; was 77 for the rocket); **11 beats, 9–18 words**, last 12; **0** narrator mentions in the beats response | prompts and length: met on n = 1 | the 11th beat (a fragment the split made) got no image prompt — qwen returned 10 for 11 lines, so it fell back to narration text; whether a split fragment confuses the shot designer is the first pending row |

Pending — batch eval (the owner halted heavy runs on 2026-12-12). Each line runs under
`until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap "rmdir ~/Lab/avs-wt/.heavy-lock" EXIT;`
on main, in this order:

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| — | sky, 1 min, character, 9:16 | qwen2.5:7b + kokoro + FLUX | everything above, end to end | run_mxkait9n: 39 s-class length, P0 shot_overlong at 32.2 s, captions over the narrator | **pending — batch eval** | — | `mkdir -p /tmp/sky && printf 'why the sky is blue' > /tmp/sky/topic.txt && bun run src/cli/index.ts run /tmp/sky --profile character --format short --minutes 1`, then `avs timeline --run <id>` and `avs tool check_film --json '{"run":"<id>"}'`. Gate: film 51–69 s; **no** `shot_overlong`, **no** `caption_over_narrator`; every beat has its own image prompt (none equal to its narration). Decides: `wordsPerMinute` 140 and the 19/15-word beat limit stay; if a fragment beat loses its prompt again, the split moves after the shot designer |
| — | the same run | — | caption plate | text shadow only | **pending — batch eval** | — | `avs tool check_film --json '{"run":"<id>","source":"pixels"}'`. Gate: 0 held `low_contrast` on any `cue-*` unit; frame at 8 s looked at — captions left of the narrator. Decides: `CAPTION_BACKING` alpha .75 (`composition/caption-lines.ts`) |
| — | rocket and Romans, 1 min, `hybrid-fast` | qwen2.5:7b | words as a band | 77 words / 39 s (rocket); P0 16.5 s shot (Romans) | **pending — batch eval** | — | `mkdir -p /tmp/rocket /tmp/romans && printf 'how a rocket reaches orbit' > /tmp/rocket/topic.txt && bun run src/cli/index.ts run /tmp/rocket --profile hybrid-fast --minutes 1`; the same for `/tmp/romans` with `how the Romans built aqueducts` and `--images 3`. Gate: script words 119–161 on both; Romans: more than 3 beats, none over 19 words, no P0. Decides: `LENGTH_TOLERANCE` 0.15; that an asked image count becomes a floor |
| — | narrator, shot-designer | qwen2.5:7b (replay) | the generic packs over every recorded call | 2/2 and 1/1 on run_flowfix_sky only | **pending — batch eval** | — | after the three runs above: `bun run eval narrator --accept` and `bun run eval shot-designer --accept`. Gate: 100 % clean, and `sqlite3 artifacts/manifest.db "select count(*) from llm_calls where purpose='beats' and response like '%narrator%' and created_at > <first run>"` is 0 on character runs. Decides nothing new; confirms C on more than one call |
| — | chat, "make a YouTube Short about black holes" | qwen2.5:7b (only if ambiguous) | shape from the words | rendered 16:9 | **pending — batch eval** | — | `bun run ui`, type it in the chat; then `make it landscape`. Gate: the reply reads "9:16 vertical"; `avs tool verify_render --json '{"run":"<id>"}'` reports 1080×1920, the reshape run 1920×1080. Decides nothing switchable; the deterministic table is tested (`test/api/chat-shape.test.ts`) |
## Can a film's images cost half? And no fake text in them (image speed, photos, lettering)

Images are 85 % of a run: run_mxk9x4jd (`hybrid-fast`, 9:16, FLUX.2-klein-4B q4, 4 steps,
genScale 0.67 → 720x1280) spent **850 s of 985 s** on 8 images — ~24 s/step, 93–104 s an
image, **5.33 GB** MLX peak (all from its `run.log`). The bench is
`img_speed.py` (script removed 2026-12-26, see git history): six fixed prompts (three rocket, three aqueduct beats
from real runs, the Spider-Man style removed), seeds 100–105, the real sidecar unchanged,
one arm per hold of the heavy lock; it writes `artifacts/img-speed/<arm>/stats.json`
(s/step from tqdm, steady s/image without the first, peak GB, thermal) and `sheet` draws
each image whole over a 1:1 crop at canvas pixels after the renderer's bicubic scale,
which is where lost detail shows. **No arm has run** (the owner stopped heavy runs);
every default is unchanged.

Gate for every speed arm: steady s/image ≤ half of `base` (the ≥2x per film) AND no
visible loss in the crop row of its sheet, judged by the owner. Only an arm passing both
changes a default. `L` = `until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30;
done; trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT;`, `B` = `sidecars/.venv/bin/python -I
img_speed.py` (script removed 2026-12-26, see git history), `O` = `artifacts/img-speed`. One line per hold, in order.

| # | arm | command | decides |
|---|---|---|---|
| 1 | base (q4, 0.67, 4 steps) | `L $B gen $O base` | the reference |
| 2 | (a) genScale 0.5 → 528x960 | `L $B gen $O s050 --scale 0.5` | `mlx/flux2-klein.genScale` in `hybrid-fast`, `vertical`, `character`, `fast-animated` |
| 3 | (a) genScale 0.4 → 432x768 | `L $B gen $O s040 --scale 0.4` | same |
| 4 | (b) 3 steps | `L $B gen $O st3 --steps 3` | `mlx/flux2-klein.steps` in the same profiles |
| 5 | (b) 2 steps | `L $B gen $O st2 --steps 2` | same |
| 6 | (d) Real-ESRGAN x2plus after 0.5 | `L $B esrgan $O s050-esr2 s050 --weights ~/.cache/avs/realesrgan/RealESRGAN_x2plus.pth` | whether to BUILD the `upscale` stage (only its schema exists; not built). Gate uses `genPlusUpscaleSPerImage` |
| 7 | (d) x2plus after 0.4 | `L $B esrgan $O s040-esr2 s040 --weights …/RealESRGAN_x2plus.pth` | same |
| 8 | (d) realesr-general-x4v3 after 0.5 | `L $B esrgan $O s050-esrgen4 s050 --weights …/realesr-general-x4v3.pth` | same, the light model |
| 9 | (c) q8 weights | `L $B gen $O q8 --model reverie-studio/flux2-klein-4b-mflux-q8` | `mlx/flux2-klein.modelPath`; also its `ramGB` (6.5) if peak > 6.5 |
| 10 | drift | `L $B gen $O base2` | nothing — if base2 differs from base by > 10 %, rows 1–9 were thermally confounded; rerun |
| 11 | sheets (no lock, PIL only) | `$B sheet $O base s050 s040 s050-esr2 s040-esr2 s050-esrgen4` and `$B sheet $O base st3 st2 q8` | the owner's quality call; PNGs in `$O/sheets/` |

Setup the batch needs: `uv pip install --python sidecars/.venv/bin/python spandrel`;
`mkdir -p ~/.cache/avs/realesrgan` and the two `.pth` from xinntao/Real-ESRGAN releases
v0.2.1 and v0.2.5.0 (BSD-3); `sidecars/.venv/bin/hf download reverie-studio/flux2-klein-4b-mflux-q8`
(Apache-2.0, 8.6 GB, the mflux layout of the q4 repo).

(e) image in parallel with tts/stt — **not built, by arithmetic**: in run_mxk9x4jd tts +
stt took 26.5 s (10:32:15.6 → 10:32:42.1) of 985 s, and `runPipeline` runs stages one
at a time (`src/pipeline/run.ts`). Overlap would need a concurrent scheduler for at most
**2.7 %**. Reopen only if a run's tts+stt grows past a minute.

(f) 0 photos for 'how a rocket reaches orbit' and 'how the Romans built aqueducts' — **not
a matcher bug**: `hybrid`, `hybrid-fast` and `vertical` pointed at
`fixtures/spiderman/images`, five Spider-Man portraits (Peter Parker, MJ, the Punisher,
Sadie Sink, the suit). There was nothing to match, and 0 was right. Fixed at the cause
by (g) below; no number claimed.

(g) Photos come from the run. The general profiles name no folder; attached images
(`<fixture>/images/`) fill it, for `avs redo` too; with none, the log says `no photos
attached to this run: generating all N images`. `spiderman` alone keeps its folder and
now routes `hybrid/photo-or-generate` to use it. Tested in
`test/providers/hybrid-photos.test.ts`; no model needed.

(h) No fake lettering. 'why the sky is blue' (run_mxkait9n) had FLUX gibberish in 3 of 4
shots, after qwen wrote "each color labeled", "a ruler with a spectrum line marked",
"a diagram showing". The fix is the harness, not the model (`src/shared/no-text.ts`):
`mlx/flux2-klein` 1.4.0 scrubs text-asking words and appends `, no text, no letters`
(in the provider, not the image stage: there it would have moved every image artifact,
the mock demo's too, which the `ir-compat` gate caught), then reads each image with OCR (photo preparation `PHOTO`, doubled
and grey — the UI preparation thresholds at luma 170 and missed grey lettering) and
regenerates once with the next seed if it reads ≥ 2 confident words; the shot-designer
pack says labels belong in motion-graphics blocks.

| date | change | before | after | verdict | remaining |
|---|---|---|---|---|---|
| 2026-12-12 | OCR rule calibration: ≥ 2 words of ≥ 3 letters at conf ≥ 80 | — | 33 real generations (21 from five runs, 12 below): **9/9 lettered caught, 0/24 false** with `PHOTO`; the UI preparation missed one (grey on dark) | kept | ~2 s an image against ~100 s to generate |
| 2026-12-12 | scrub + tail, 6 sky prompts, seeds 0–5, 720x1280, 4 steps (`no-text.ts before\|after` (script removed 2026-12-26, see git history)) | **5/6** read text (0–2 reproduce the owner's shots word for word; 4 and 5 asked for none and drew it anyway) | **0/6 by OCR, 1/6 by eye** (two grey lines under the sunset, `artifacts/no-text/after-v1/5.png`) — run before `PHOTO` existed, so no retry fired | scrub kept; the miss is what `PHOTO` fixes | row below |
| — | the same, with `PHOTO` and the retry | 5/6 | **pending — batch eval**: `L no-text.ts after` (script removed 2026-12-26, see git history) | — | gate 0/6 by OCR AND by eye; decides nothing switchable (the fix is always on) — a miss means the threshold or `PHOTO` is wrong |
| — | shot-designer pack: "labels belong in motion-graphics blocks" (`ollama/qwen-beats` 1.4.0) | recorded run: 3/6 prompts ask for text | **pending — batch eval**: old pack `mkdir -p /tmp/oldpack/agents/shot-designer && git show b8299b3:agents/shot-designer/AGENT.md > /tmp/oldpack/agents/shot-designer/AGENT.md && cd /tmp/oldpack && L bun ~/Lab/ai-video-studio/no-text-beats.ts` (script removed 2026-12-26, see git history) (the pack loads from the cwd's `agents/`), new pack, from the repo, `L no-text-beats.ts` (script removed 2026-12-26, see git history) (3 runs each, `no-screen-text` count) | — | gate: new < old summed over 3 runs, else revert the pack line |
| — | `bun run eval shot-designer` over a manifest with recorded beats calls | 2/2 (100 %), old pack and old rule | **pending — batch eval**: `L bun run eval shot-designer` on main (its `artifacts/manifest.db` has them) | — | clears `agents:check` ("instruction changed since it was last measured"); the widened `no-screen-text` rule will now count the old 'sky' call as a breach — that is the rule working, not a regression |
## Can an effect stay locked to the scene as the camera moves? (`camera` spike, plan 07 S14)

Spike before any stage (plan 07 §8: "Homography world lock fails on ordinary phone
footage"). Run by `sidecars/.venv/bin/python -I camera_spike.py` (script removed 2026-12-26, see git history)
(CPU OpenCV only) and `… camera_depth_spike.py` (one depth model, five frames), each
under the shared heavy lock. No language model.

**There are no real moving-camera clips with labels.** The three §4.8 clips for this
gate — a pan, hand shake, a walk with parallax — are owner slots `owner-07/08/09`
(§10 Q2, unanswered). So the spike drives the estimator with **exact synthetic camera
motion over real footage**: `wave` is locked off (measured: 1.6 px of global motion at
320 px wide over 5 s), so a moving 1280×720 crop window over its 1920×1080 frames is a
camera move whose true homography is known for every frame, while the person in it
still waves for real. Pan: 128 px/s for 5 s. Shake: a smoothed random walk, ±24 px and
±1.5°. Parallax: frame 0 of `wave` warped by its relative depth as the camera slides
sideways (near pixels move more), so no single homography fits. Drift = the worst
error, over 5 s and four points at the quarter-points of the frame, of the estimate
against the truth, as a share of the width. `held-camera` and `juggling` (real,
hand-held, no labels) report only share resolved, inliers and residual.

Criteria written before running (§S14): drift ≤ 1 % of width over 5 s on pan and
shake; parallax `unresolved`. Depth is built **only if** on five frames of a
locked-off clip it is (1) stable — background relative depth, aligned per frame by
scale and shift to the first, moves < 5 % (median abs relative); (2) agrees with the
person — ≥ 90 % of the person's moving pixels (differing from the clip's median frame)
read nearer than the background median;
(3) cheap — at 5 fps sampling ≤ 2× real time, peak < 2 GB; and (4) something in this
slice reads it that the matte does not already give.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | depth spike (5 frames of `wave`, 0–2 s) | `depth-anything/Depth-Anything-V2-Small-hf` (Apache-2.0) via transformers, MPS | relative depth, the four criteria above | — (nothing measured depth) | (1) background drift after per-frame scale+shift **0.010–0.022** (gate < 0.05: **met**); (2) the person's moving pixels read nearer than the background median **0.49–0.52** (gate ≥ 0.9: **missed**); (3) **0.15–0.23 s a frame** after the first (1.15 s), so **1.0 s/s at 5 fps** (met), load 84 s (first download), peak **2.11 GB** (gate < 2: **missed**, by 0.11); (4) nothing in this slice reads depth that the matte does not give | **depth not built into any profile.** The stage and provider exist as code behind a switch (`depth: [python/depth-anything-v2-small]` in a profile), off. By eye the map does separate the three people from the wall (`evals/camera/wave-depth.png`), so (2) is partly the metric: the dilated motion mask takes in wall round a waving hand, and a thin blurred hand reads near the wall's depth. The decisive miss is (4) | a per-particle-per-frame `behind`/`front` from depth (ADR 0025's consequence) is the reader that would justify it; re-run with a person matte instead of the motion mask then |
| — | camera spike (synthetic pan, shake, parallax over `wave`; `held-camera`, `juggling`) | `opencv/planar` 1.0.0 (`sidecars/track_camera.py`; ORB 3000, ratio 0.75, RANSAC 3 px; unresolved under 12 inliers or < 0.5 on one plane; keyframe at < 0.5 of its inliers) | world lock by a homography per frame | none (effects drawn in screen space) | **pending — batch eval** (stopped by the owner before it ran, 2026-12-12) | — | `until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap "rmdir ~/Lab/avs-wt/.heavy-lock" EXIT; sidecars/.venv/bin/python -I camera_spike.py --json evals/camera/spike.json` (script removed 2026-12-26, see git history) (CPU only, about a minute). **Gate:** `maxDriftOfWidth` ≤ 0.01 with every frame measured on `pan` and `shake` (both arms); on `parallax`, `firstUnresolvedS` not null and `maxDriftOfWidth` ≤ 0.01 over the frames it did call measured (no silent drift). **Decides:** uncomment `camera: [opencv/planar]` in `profiles/track.yaml` (pass), or leave it off and tune `MIN_RATIO`/`REFRESH` in a new row (fail). Also says whether the person-masked arm beats all-features — if it does, `camera` should take `matte` upstream |
| — | camera on the owner's clips (`owner-07` pan, `owner-08` shake, `owner-09` parallax walk) | `opencv/planar` 1.0.0 | the same, on real phone footage | the spike row above | **pending — clips** (plan 07 §10 Q2) | — | once the three slots hold clips (`evals/track/owner/README.md`): the same lock line, then `sidecars/.venv/bin/python -I camera_spike.py --real owner-07,owner-08,owner-09 --json evals/camera/owner.json` (script removed 2026-12-26, see git history). **Gate:** `owner-09` reports `unresolved` (`firstUnresolvedS` not null); 07 and 08 locked ≥ 95 % of frames. Drift ≤ 1 % of width on 07/08 needs four background points labelled on 10 frames each, which `label.html` does not take yet. **Decides:** whether the line above stays on for phone footage |
| — | a world-locked effect on a real clip, rendered and looked at | `opencv/planar` → bake → `browser/hyperframes` 2.2.0 | stars stay in the scene through a pan | S13's screen-space render (pending row in `react`) | **pending — batch eval** | — | after the spike row passes and the `track` line is on: the same lock line, then `bun run src/cli/index.ts run <dir-with-video/> --profile track` on a panning clip, `avs tool read_tracks '{}'` (camera `locked`, `lost`), stage `{"op":"effect","block":"star-particles","clip":"clip-0000","fromMs":<a reach>,"seconds":3}` through `avs tool propose_edit`, render, and `avs diff` against the same film under a profile without `camera`: the stars must keep their place on the wall behind the person. **Decides:** nothing switches; it is the look the gate numbers stand for |
| — | depth, re-measured | `python/depth-anything-v2-small` 1.0.0 | criterion (2) with a real person matte | the depth row above | **pending — only when a reader exists** | — | the same lock line, then `sidecars/.venv/bin/python -I camera_depth_spike.py` (script removed 2026-12-26, see git history) (writes `evals/camera/depth-spike.json`). **Gate:** the four criteria above. **Decides:** routing `depth` in `profiles/track.yaml` |
| — | the owner's first VFX film, re-rendered (V1–V3) | `mediapipe/tasks` + `mediapipe/selfie` (frozen) → bake → `browser/hyperframes` 2.2.0 | the effect on the clip's own rectangle; every hand pushes; footage `fit: blur` | `run_mxkcbh7q` (`render-0000-c63864a121bc.mp4`): stars over the whole 9:16 canvas, bars included; the scatter at canvas y ≈ 0.15 — in the top bar — because the hands (clip y ≈ 0.15) were drawn in canvas fractions; one hand of three pushing; black bars | **pending — batch eval** | — | on main, in `~/Lab/ai-video-studio`: the lock line, then `bun run src/cli/index.ts redo compose --from-run run_mxkcbh7q` (re-composes against the frozen analysis, renders after), and look at 1.2 s and 2.5 s: stars only on the footage band, holes round each waving hand, a blurred fill where the bars were. Exact, no model: the positions are tested in `test/stages/compose-effects-fit.test.ts`, the fill in Chrome in `test/providers/browser-footage.test.ts`. **Decides:** nothing switches; it is the look the tests stand for |
| — | the same clip with no format named (V4) | — | a footage film takes its first clip's shape | `run_mxkb5yue`: 16:9 clip on a 9:16 short | **pending — batch eval** | — | the lock line, then `bun run src/cli/index.ts run fixtures/vfx-wave --profile track --project samples` (no `--format`): the run line must say `format=long` and the film be 1920×1080. Exact, tested in `test/shared/footage-format.test.ts`. **Decides:** nothing switches |

## Do attached images make the film, with nothing generated? (supplied images, owner's flow)

The owner's flow: "I upload my images and ask for an animated video with them — image
generation should mostly not be needed." run_mxkcsqwb (thread thr_mxkcsqt4rvj5): five
images sent with "make a 1 minute animated video about how a rocket reaches orbit using
these images". The script saw them; `hybrid/photo-or-generate` (embedding, floor 0.62)
logged **`0 from photos, 10 generated (embedding)`** and spent ~17 min on FLUX. The topic
was **"how a rocket reaches orbit using"**.

Also found while fixing it: since fdb5d27 dropped `dir:` from the general profiles,
`withFixtureImages` rewrote nothing on the router (it only rewrote keys already present),
so on main an attached image never reached it at all — every beat generated, logged as
`no photos attached`. Fixed at the cause (`fixture-assets.ts`: a photo router always
gets `dir`), tested in `test/cli/fixture-assets.test.ts`.

What changed (all code + tests, no model run):
- attached images are the film: the brief sets `useAll` (and `generate` = images asked
  for minus attached) on the router; `spreadImages` gives every image to the beats in
  order — held across neighbouring beats when there are fewer images, several to a
  beat (`morePaths`, one shot each, same narration and captions) when there are more;
  embeddings only order them (`orderBySimilarity`), never reject one; FLUX runs only for
  the asked-for extras (`hybrid/photo-or-generate` 1.3.0, `local/folder` 1.1.0);
- the reply and the image stage's note say `using your 5 images, generating 0`;
- attachment phrases ("using these images", "with the photos I uploaded", "from my
  images") are stripped from the topic (`test/shared/attached-topic.test.ts`);
- a picture held across beats never plays its last move backwards (seeds 2k/2k+1 were
  mirror moves); other films keep their exact moves (the `ir-compat` hash is unchanged).

| date | change | before | after | verdict | remaining |
|---|---|---|---|---|---|
| 2026-12-12 | unit tests: 5 images / 10 beats, 5 / 3, 5 attached + 8 asked | 0 photos, 10 generated (run_mxkcsqwb log) | all 5 used, **0 generated**; 5 over 3 beats; 3 generated when 8 asked (`test/providers/hybrid-photos.test.ts`) | kept | the real run below |
| — | the same request, end to end | 0 / 10, ~17 min of FLUX, topic "…using" | **pending — batch eval**: `mkdir -p /tmp/rocket/images && cp ~/Lab/ai-video-studio/runs/run_mxkcsqwb/fixture/images/* /tmp/rocket/images/ && printf 'how a rocket reaches orbit' > /tmp/rocket/topic.txt && L bun run src/cli/index.ts run /tmp/rocket --profile fast-animated --format long --minutes 1`, then `grep -E 'using your\|generating\|mlx' runs/<id>/run.log` and `avs timeline <id>` | — | gate: log says `using your 5 images, generating 0`, no `mlx/flux2-klein` unit, image stage seconds not minutes; by eye: every image appears, held ones move differently, captions still on the words |
| — | the chat path, same five images | as above | **pending — batch eval**: in the UI, attach the five and send the run_mxkcsqwb sentence | — | gate: reply reads `making "how a rocket reaches orbit" · … · using your 5 images, generating 0` |
## Can a generated presenter talk, on this Mac, and look the part? (`presenter`, ADR 0026)

The talking character of `~/Lab/refs/reports/youtube-look.md` Part 2, LivePortrait route.
Built code-and-tests only; **nothing below has been run.** Every row is for the one
eval runner, in order, each under the shared heavy lock:
`until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT`
(written "the lock line" below). The profile stays opt-in (`--profile presenter`) until
rows 1–4 pass; then a new row turns it on by routing `lipsync: [mlx/liveportrait, envelope/rms]`
in `profiles/character.yaml`.

Licences, read 2026-12-12 (ADR 0026 has the sources): `vanch007/mlx-liveportrait` code MIT
(pinned e789d64); `vanch007/LivePortrait-MLX` weights MIT (revision 5bf3b818, LICENSE read),
converted from `KlingTeam/LivePortrait` MIT; deps mlx MIT, numpy BSD-3, opencv-python
Apache-2.0, huggingface-hub Apache-2.0; FLUX.2-klein-4B Apache-2.0. Driver: our own RMS
mouth track (no driving video, no audio model) through upstream LivePortrait's hand-set
lip and blink offsets (MIT). Rejected on licence: InsightFace (non-commercial), the
port's `v2v` assets (AGPL/GPL), JoyVASA's pipeline (InsightFace), FLUX.2-klein-9B.

Also in `bun run check`: `test/shared/presenter-drive.test.ts` (the per-frame drive),
`test/shared/presenter-rig.test.ts` (portrait rig, sheet commands, 4B only),
`test/providers/lipsync-mlx-liveportrait.test.ts` (fake sidecar: job, fallback, out),
`test/providers/liveportrait-offsets.test.ts` (the sidecar's offsets, real numpy),
`test/stages/compose-presenter.test.ts` (clips at their narration; beside the captions
on 1920×1080 and 1080×1920, `caption_over_narrator` clean).

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| — | 1. install + weights | `mlx-liveportrait` e789d64, `vanch007/LivePortrait-MLX` 5bf3b818 | add the package to the sidecar venv, download the four weight files | not installed | **pending — batch eval** | — | the lock line, then `uv pip install --python sidecars/.venv --no-deps "mlx-liveportrait @ git+https://github.com/vanch007/mlx-liveportrait@e789d64e414a203032ff218677ef15cb3fd455ea"` (no `[v2v]`, no `[convert]`), `sidecars/.venv/bin/python -I -c "from huggingface_hub import snapshot_download as s; print(s('vanch007/LivePortrait-MLX', revision='5bf3b818aef30ba62b2a22e7da7a18f288e93573'))"`, `ls` that directory, `bun run src/cli/index.ts doctor --profile presenter`. **Gate:** `doctor` lists `mlx/liveportrait` available; the snapshot holds exactly `feature_extractor`, `motion_extractor`, `warping_module`, `spade_generator` `.safetensors` (+ `config.json`, `LICENSE`, `README.md`) and no `.onnx`; `pip list` shows no `insightface`, `onnxruntime` or `ultralytics`. The venv is shared with the main checkout: note it in the row. **Decides:** whether rows 2–4 can run |
| — | 2. the character sheet | FLUX.2-klein-4B q4 (mflux 0.24.0), seed 7, 1024² | `avs character sheet presenter`: front by text-to-image, 5 poses by edit mode | no presenter | **pending — batch eval** | — | the lock line, then `bun run src/cli/index.ts character sheet presenter` (writes `characters/presenter/sheet/*.png` and `sheet.json` with seconds per image). **Gate:** each image ≤ 180 s (`sheet.json`); `front.png` is one face, centred, head and shoulders, eyes open, mouth closed, no text, no logo, no brand colour; the owner judges ≥ 4 of 5 poses "the same person" (face, hair, sweater). Under 4: re-run the misses with `--force` after adding the front view twice as reference, then the LoRA route (report §2a). **Decides:** commit `sheet/` as the channel's presenter, or change `seed`/`prompt` in `rig.yaml` and re-run |
| — | 3. a 10 s talking clip, timed per frame | `mlx/liveportrait` 1.0.0 (`sidecars/talk_liveportrait.py`), 512², 30 fps, `lipOpen` 100, `blink` 30, `swayDeg` 2 | `front.png` + 10 s of Kokoro (`evals/character` s01+s02) | — | **pending — batch eval** | — | the lock line, then `presenter.ts` (script removed 2026-12-26, see git history) (writes `evals/presenter/{clip,talking}.mp4`, `sheet.png`, `result.json` with `msEach` for all 300 frames). **Gate (speed):** `framesPerSecond` ≥ 3, i.e. a 60 s Short's 1,800 frames in ≤ 10 min; report `msPerFrame`, `p95MsPerFrame`, `loadMs`, and thermal drift (first 30 vs last 30 of `msEach`). **Gate (memory):** `peakMemoryGB` < 4 — then set `meta.ramGB` from it (and bump `version`). **Decides:** whether the profile is affordable on this M4 |
| — | 4. look and lip-sync against `ref-style-character.png` | as row 3 | the owner watches `evals/presenter/talking.mp4` once at full speed beside `~/Lab/refs/reports/ref-style-character.png` | — | **pending — batch eval** | — | no extra command. **Gate (look):** fail on any of hair tearing at its edge, the face swimming or changing identity, the mouth interior or teeth smearing, the eyes not reopening after a blink, a visible jump at 0 s or 10 s against `still.png`. **Gate (lips):** with the sound off, the pause at ~8.2 s (s01→s02) and the closed mouth before "The" are visible; lips open on speech, not on silence. Mouth too shut or gaping, blinks too strong: change `lipOpen`/`blink` in a new row, not this one. **Decides:** with rows 1–3, turning `presenter` on (the row that routes it in `character.yaml`) |
| — | 5. a whole film, both shapes | `presenter` profile end to end | `--profile presenter` on 16:9 and on 9:16 | `character` (drawn `pip`) | **pending — batch eval** | — | after rows 1–4 pass: the lock line, then `bun run src/cli/index.ts run fixtures/demo --profile presenter --format long` and the same with `--format short`; `avs timeline --run <id>` for each (every `lipsync` unit by `mlx/liveportrait`, none fallen back); `avs check-film --run <id>`. **Gate:** no `caption_over_narrator` on either; at a frame mid-beat the presenter is square, low right, and the caption column ends left of it (exact, tested in `compose-presenter.test.ts`; this row is the look); lipsync wall clock per film second recorded. **Decides:** nothing more switches |

## Does a still move? (`motion`: sub-shots, then parallax)

The owner watched run_mxkeuevl (in `~/Lab/ai-video-studio`: 5 supplied images, 58 s,
`artifacts/run_mxkeuevl/compose/pure-compose/compose-0000-007bac0056a5.json`) and said
"animation did not happen". Each image was one Ken Burns crop move; shot-0003 held one
image for 12.2 s under a single 27% pull, and compose raised P0 `shot_overlong` and
shipped it.

**(A) sub-shots, built** (compose 1.2.0, `src/shared/sub-shots.ts`, `src/shared/saliency.ts`).
A shot over 4 s (1.1.0 split only over the film check's 9 s; the owner moved it to 4 s:
"a picture should never sit on one move for long") becomes ⌈d / 4 s⌉ continuous moves over
the same image — push to its region of interest, lateral pan, a closer look on long
shots, pull back to wide — each starting where the last ended, so the cut between them
is invisible. Region of interest: forward-difference edges on a 64×36 grey thumbnail, a
⅓-frame box sum, a centre weight (σ 0.3 of the frame); no model. Seeded: the seed's
parity picks the side visited first. Shots of 4 s and under are untouched. Every longer
film's timeline changed, the demo's included (its pinned `ir-compat` hashes were moved
deliberately, with the reason in `test/stages/compose-compat.test.ts`).
Tests: `test/stages/compose-overlong.test.ts`, `test/shared/saliency.test.ts`.

| date | corpus | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|
| 2026-12-12 | run_mxkeuevl's own timeline, re-split in a scratch test (focus from its real images; no render) | sub-shots | P0 `shot_overlong` shot-0003; longest single move 12.2 s | **no P0/P1**; shot-0003 is 4 moves of 3.05 s (push 0→15% toward the focus, pan 10% of the frame, closer to 23%, pull to wide); focus ~65 ms an image (10 images, after the first ffmpeg spawn at ~105 ms) | kept (1.1.0) | superseded by the 4 s row below |
| 2026-12-12 | the same, at 4 s (compose 1.2.0) | split every shot over 4 s | 10 shots, longest move 12.2 s, P0 `shot_overlong`, every move 42 px/s | **no P0/P1**; 19 moves, longest 3.65 s, 42–144 px/s (floor 20, lurch 160) | kept | the render row below |
| — | the same five images, end to end | sub-shots | as above | **pending — batch eval**: the lock line (`until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT`), then `mkdir -p /tmp/rocket5/images && cp ~/Lab/ai-video-studio/runs/run_mxkeuevl/fixture/images/* /tmp/rocket5/images/ && printf 'how a rocket reaches orbit' > /tmp/rocket5/topic.txt && bun run src/cli/index.ts run /tmp/rocket5 --profile fast-animated --format long --minutes 1`, then `avs timeline <id>` and `avs check-film --run <id>` | — | gate: no `shot_overlong`, no `move_lurch`/`move_imperceptible`; by eye: every image visibly moves, the 12 s picture pushes, pans and pulls, captions on the words |

**Removed 2026-12-26, never evaluated (ADR 0037, note): the pending rows below will not run.**

**(B) 2.5D parallax, built as code + tests, switch off** (`python/depth-anything-v2-small`
1.1.0 layers a still; compose's `parallax.ts`; `ImageElement.parallax`, requirement
`parallax`; `browser/hyperframes` 2.6.0 draws it). Depth Anything V2 **Small** only
(Apache-2.0; Base/Large are CC-BY-NC); OpenCV inpainting Apache-2.0. The switch is
`--profile parallax` (fast-animated + `depth`); no default profile routes `depth` until rows below pass. Tests:
`test/stages/compose-parallax.test.ts` (IR, refusal by ffmpeg, a seamless sweep across
sub-shots, the page deterministic and the near layer moving 4× the far),
`test/stages/depth-still.test.ts` (supplied pictures only, once each; the sidecar's layers on
a synthetic depth map, real numpy/OpenCV).

| date | corpus | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|
| — | 1. ms per image | depth + layers, one still at a time | not measured | **pending — batch eval**: the lock line, then the row 2 run (`--profile parallax`); `grep 'still layered' runs/<id>/run.log` gives ms per image, `avs timeline <id>` the stage total and the depth sidecar's load | — | record: load ms, ms per image (5 images), peak GB (S14 measured 0.15–0.23 s a frame and 2.11 GB at 720p for clips) |
| — | 2. the five images, end to end, with parallax | layers on, `browser/hyperframes` 2.6.0 | the (A) render above | **pending — batch eval**: the lock line, then `mkdir -p /tmp/rocket5/images && cp ~/Lab/ai-video-studio/runs/run_mxkeuevl/fixture/images/* /tmp/rocket5/images/ && printf 'how a rocket reaches orbit' > /tmp/rocket5/topic.txt && bun run src/cli/index.ts run /tmp/rocket5 --profile parallax --format long --minutes 1`, then `avs check-film --run <id>` and `check_film '{"source":"pixels"}'` | — | gate: render succeeds; no new P0/P1; by eye on all 5 pictures: depth reads (subject slides over its background), no tearing or ghost at the subject's edge, no edge strip at the frame sides. Pass → a new row routes `depth` in `profiles/fast-animated.yaml` (ON for supplied images) and deletes `profiles/parallax.yaml`; miss → stays off, record which picture and why |

| 2026-12-12 | script length | pending — batch eval | chat: "make a 30 second vertical short about why the sky is blue" | film 26–34 s; trace shows expand only on short sections | decides nothing; verifies 1.7.0 |
## Image-to-video on stills: affordable on this Mac, and clean? (`i2v`, ADR 0027)

**2026-12-12, ADR 0027 amended:** the routed provider is now `sdcpp/wan2.2-ti2v-5b-q4` — GGUF
weights (~8.5 GB) through stable-diffusion.cpp, instead of a 34 GB download plus a 4-bit convert —
so rows 1–4 below are superseded by rows 5–8 (`test/providers/video-sdcpp-wan2.2-ti2v-5b-q4.test.ts`:
a fake `sd-cli`, argv, the fill to the shot measured by ffprobe, unavailable without binary or
weights; `test/core/profile-video-route.test.ts`; `test/cli/doctor.test.ts` `checkAvailable`).

**The MLX path below was removed 2026-12-26 (ADR 0027, note).**

Motion inside the picture: Wan2.2-TI2V-5B on MLX (`mlx/wan2.2-ti2v-5b`, `sidecars/i2v_wan.py`)
animates a beat's still, controllable `off | hero | all` plus per-shot marks. Built
code-and-tests only; **nothing below has been run** — no install, no weights, no clip. Every
row is for the one eval runner, in order, each under the shared heavy lock:
`until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT`
("the lock line" below). The routed profiles fall back to the still while the model is
absent, so nothing changes for a film until row 1 is done. The chat's time estimate
(`MINUTES_PER_SHOT = 15` in `src/shared/animate.ts`) is a placeholder until row 2 measures it.

Licences, read 2026-12-12 (ADR 0027 has the detail): weights `Wan-AI/Wan2.2-TI2V-5B` Apache-2.0
(revision 921dbaf3f1674a56f47e83fb80a34bac8a8f203e); code `Wan-Video/Wan2.2` Apache-2.0
(LICENSE.txt read); runtime `Blaizzy/mlx-video` MIT (pinned 87db56a); its deps mlx MIT, numpy
BSD-3, safetensors / huggingface_hub / transformers / opencv-python / ftfy Apache-2.0, tqdm
MPL-2.0+MIT, Pillow MIT-CMU, mlx-vlm MIT, rich MIT, librosa ISC, imageio / imageio-ffmpeg BSD-2.
Rejected: LTX-Video weights (LTXV Open Weights License: $10M revenue threshold, mandatory
machine-generated disclaimer on outputs, remote restriction, pass-through terms); Wan2.1-I2V-14B
(Apache-2.0, but ~28 GB bf16 — memory).

Also in `bun run check`: `test/shared/animate.test.ts` (levels, marks, fill, prompt, estimate
text), `test/shared/animate-intent.test.ts` (the chat words, table-driven), `test/stages/video.test.ts`
(which beats; one more mark = one more unit, the rest unchanged), `test/providers/video-mlx-wan2.2-ti2v-5b.test.ts`
(fake sidecar: job, model size by orientation, fill argv, a load failure fails units),
`test/stages/compose-animate.test.ts`, `test/pipeline/none-terminal.test.ts` (no model = still
film, not a failed run), `test/pipeline/animate-run.test.ts`, `test/api/animate-spawn.test.ts`,
`ui/src/components/__tests__/chat-turn-animate.test.tsx`.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| — | 1. install + weights + conversion | `mlx-video` 87db56a, `Wan-AI/Wan2.2-TI2V-5B` 921dbaf | add the package to the sidecar venv, download and convert to 4-bit MLX | not installed | **superseded** by row 5 (ADR 0027 amended: GGUF via sd.cpp) | — | the lock line, then the three commands in docs/08-running.md "Image-to-video" (`uv pip install ...`, `hf download ... --revision 921dbaf...`, `python -m mlx_video.models.wan_2.convert ... --quantize --bits 4 --group-size 64`). Then `sidecars/.venv/bin/python -m pip freeze` and pin every package it added in `sidecars/requirements.txt` (`sidecar:install` runs `--no-deps`), and check each new package's licence permits commercial use (list them in this row). **Gate:** `bun run src/cli/index.ts doctor --profile hybrid-fast` lists `mlx/wan2.2-ti2v-5b` available; `models/wan2.2-ti2v-5b-mlx-q4/` exists; no new package is non-commercial or (A)GPL. The venv is shared with the main checkout: note it here. **Decides:** whether rows 2–4 can run |
| — | 2. one 5 s clip: time and peak memory | `mlx/wan2.2-ti2v-5b` 1.0.0, 1280×704, 121 frames, model-default steps | one still (`fixtures/demo` beat 0's image, or any 16:9 PNG) | — | **superseded** by row 6 | — | the lock line, then `echo '{"unitId":"video-0000","imagePath":"<still.png>","prompt":"<that beat's imagePrompt>, subtle natural motion, slow camera push-in, consistent with the first frame, no new objects","seed":1,"width":1280,"height":704,"frames":121,"fps":24,"rawPath":"evals/i2v/raw.mp4","outPath":"evals/i2v/clip.mp4","ffmpeg":"ffmpeg","fill":["-y","-i","evals/i2v/raw.mp4","-t","5.000","-an","-c:v","libx264","-pix_fmt","yuv420p","-crf","18","evals/i2v/clip.mp4"]}' \| AVS_WAN_MODEL_DIR=models/wan2.2-ti2v-5b-mlx-q4 sidecars/.venv/bin/python -I sidecars/i2v_wan.py` (mkdir `evals/i2v` first); record `seconds`, `msPerFrame`, `peakMemoryGB` from the result line and the load time from `ready`; watch `footprint -p` and thermal state. **Gate:** peak ≤ 11 GB (the Governor's budget; above it, a Governor `totalGB` change first) and ≤ 20 min for the clip. Then set `MINUTES_PER_SHOT` from `seconds` (rounded up) and `meta.ramGB` from the peak, bump `meta.version`. Too slow: re-run with `steps` 20 (the `steps` param) as a new row, not this one. **Decides:** whether `hero` is affordable on this M4 |
| — | 3. quality: no warping, first frame is the still | as row 2 | `evals/i2v/clip.mp4` against its still | — | **superseded** by row 7, then row 14 | — | no extra model. **Gate (first frame):** `ffmpeg -i evals/i2v/clip.mp4 -i <still.png> -lavfi "[0:v]trim=end_frame=1,scale=1280:704[a];[1:v]scale=1280:704[b];[a][b]ssim" -f null - 2>&1 \| grep SSIM` → All ≥ 0.90. **Gate (look, owner watches once at full speed, then a still with a person in it, e.g. an attached photo):** fail on any face warping or melting, limbs or hands morphing, text or logos appearing, the scene changing identity, a jump at the loop point of a forward-back fill. Fails: routed profiles go `animate: off` (a new row) until a fix. **Decides:** keeping `hero` the default |
| — | 4. hero vs all on a 1-minute film | `hybrid-fast` end to end | `--animate hero` vs `--animate all` | the same film with `--animate off` | **superseded** by row 8 | — | after rows 1–3 pass: the lock line, then `bun run src/cli/index.ts run fixtures/demo --profile hybrid-fast --format long --minutes 1 --animate off --project i2v`, the same with `--animate hero` and with `--animate all` (same `--project`, so stills, voice and script are cache hits and only `video` + render differ); `avs timeline --run <id>` for each: the `video` stage's wall clock, units made, any "shipping without"; render provider (ffmpeg for off, browser for hero/all) and its time. **Gate:** hero adds ≤ 1 clip's time + the browser render; all's time recorded per shot; no `video` unit fell back. Then in the chat, on the `hero` run, "animate shot 3" + render: only `video-0003` is made (timeline shows the rest reused). **Decides:** whether the chat should warn before `all` on long films |
| — | 5. build sd.cpp; GGUF weights in place (supersedes row 1: ADR 0027 amended) | `leejet/stable-diffusion.cpp` 571e42f (MIT), `QuantStack/Wan2.2-TI2V-5B-GGUF` 57437632dd Q4_K_M + VAE, `city96/umt5-xxl-encoder-gguf` b535255bee Q4_K_M (Apache-2.0) | `scripts/build-sdcpp.sh` in the main checkout | not built | **done** — measured row 5 below | — | the lock line, then `scripts/build-sdcpp.sh` (record wall clock). The weights the owner downloaded: `ls -l models/wan2.2-ti2v-5b-gguf/Wan2.2-TI2V-5B-Q4_K_M.gguf models/wan2.2-ti2v-5b-gguf/VAE/Wan2.2_VAE.safetensors models/wan2.2-ti2v-5b-gguf/umt5/umt5-xxl-encoder-Q4_K_M.gguf` (sizes here; ~8.5 GB together). **Gate:** `bun run src/cli/index.ts doctor --profile hybrid-fast` has no `video sdcpp/wan2.2-ti2v-5b-q4` line. **Decides:** whether rows 6–8 can run |
| — | 6. one 5 s clip: time and peak memory on this 32 GB M4 (supersedes row 2) | `sdcpp/wan2.2-ti2v-5b-q4` 1.0.0, 1280×704, 121 frames at 24 fps, euler, CFG 6, flow shift 3, sd-cli default steps | one still (`fixtures/demo` beat 0's image, or any 16:9 PNG) | — | **done** — measured row 6 below (stopped); settings then changed, rows 9-14 | — | the lock line, then `mkdir -p evals/i2v && /usr/bin/time -l vendor/stable-diffusion.cpp/build/bin/sd-cli -M vid_gen --diffusion-model models/wan2.2-ti2v-5b-gguf/Wan2.2-TI2V-5B-Q4_K_M.gguf --vae models/wan2.2-ti2v-5b-gguf/VAE/Wan2.2_VAE.safetensors --t5xxl models/wan2.2-ti2v-5b-gguf/umt5/umt5-xxl-encoder-Q4_K_M.gguf -i <still.png> -p "<that beat's imagePrompt>, subtle natural motion, slow camera push-in, consistent with the first frame, no new objects" --cfg-scale 6 --sampling-method euler --flow-shift 3 -W 1280 -H 704 --video-frames 121 --fps 24 --seed 1 -o evals/i2v/raw.avi -v` (the argv the provider builds, minus the negative prompt); record wall clock (`real`), "peak memory footprint" (bytes → GB), sd-cli's per-step time, and thermal state (`pmset -g therm`). **Gate:** peak ≤ 11 GB (`meta.ramGB`; the Governor's budget on 32 GB is 27) and ≤ 20 min for the clip. Then set `MINUTES_PER_SHOT` (src/shared/animate.ts) from the wall clock rounded up and `meta.ramGB` from the peak, bump `meta.version`. Too slow: a new row with `--steps 20` or lower, then with `--vae-tiling`, not this one. **Decides:** whether `hero` is affordable on this M4 |
| 2026-12-12 | 5. sd.cpp installed (measured) | official release `master-1233-571e42f`, `sd-master-571e42f-bin-Darwin-macOS-26.7.3-arm64.zip` sha256 cd2447cb…21df (48,532,145 B; universal x86_64+arm64, links Metal.framework; licences inside: sd.cpp MIT, ggml MIT, libwebm/libwebp BSD-3, BoringSSL Apache-2.0/ISC) | `scripts/build-sdcpp.sh` (release zip by default, `SDCPP_ZIP=<path>` for a zip already fetched, `--source` = depth-1 Metal build as fallback) | source clone stalled twice on the owner's link (5–16 KB/s then) | **46 s** to fetch, verify and unpack; `sd-cli --version` → commit 571e42f; `--help` lists `vid_gen`, `-i`, `--t5xxl`, `--video-frames`, `--fps`, `--flow-shift`. Weights present: `Wan2.2-TI2V-5B-Q4_K_M.gguf` 3,433,116,000 B, `VAE/Wan2.2_VAE.safetensors` 1,409,400,960 B, `umt5/umt5-xxl-encoder-Q4_K_M.gguf` 3,655,145,312 B (8.50 GB) | met | `avs doctor` gate not run (it needs `AVS_WAN_GGUF_DIR` in the worktree; the files are in the main checkout) |
| 2026-12-12 | 6. one 5 s clip at full size (measured, **stopped**) | `sd-cli` 571e42f release, Q4_K_M + Q4_K_M umt5 + Wan2.2 VAE; **704×1280 (9:16), 121 frames, 24 fps**, euler, 20 steps, CFG 6, flow shift 3, seed 1, `-v` | still `run_mxkhw9gg` image-0000 (720×1280), its rocket imagePrompt + "subtle natural motion, slow camera push-in, …" | — | load + VAE-encode the still **98.8 s**; text encode **8.7 s + 2.5 s** (cond / uncond); DiT load 5.9 s; sampling: **step 1 of 20 not done after > 9 min** (GPU 91–99 % busy, no thermal warning) → ETA ~3 h; killed by the owner at **690 s** wall (rc 143). Peak memory footprint **5.48 GB** (`/usr/bin/time -l`; `footprint -p` sampled 4.0–5.1 GB), RSS 5.32 GB | **missed: time** (gate ≤ 20 min/clip); memory well inside (≤ 11 GB) | full size is unaffordable on this M4: the integrator's quick test (480×832, 49 frames, 20 steps) is the next number; then fewer `steps`, a smaller size/fewer frames as provider params, before any film. Note: `sd-cli` writes its step bar to stdout, block-buffered when redirected — per-step times only appear at exit; run it under `script -q` for live steps |
| 2026-12-12 | 9. baseline at 480p (run #1) | release 571e42f; Wan2.2-TI2V-5B Q4_K_M + umt5 Q4_K_M + **full Wan2.2 VAE**; 480×832, 49 frames (2.04 s), 24 fps, euler, 20 steps, CFG 6, flow shift 3, flash auto | the rocket still (`run_mxkhw9gg` image-0000) and its image prompt | row 6 (full size, > 9 min/step) | VAE-encode **57 s**; sampling **1770 s** (76–108 s/step); full-VAE decode **> 35 min, killed**; total > 65 min | **rejected: time** — the full VAE on Metal costs more than the denoise | evidence `~/Lab/refs/evidence/i2v-2026-12-12/``1-baseline/` (run.sh, sd.log; `fullsize-704x1280-run/` holds row 6's logs) |
| 2026-12-12 | 10. FastWan, slow attention flag (run #2) | `FastWan2.2-TI2V-5B` q6_k (Apache-2.0, 3-step DMD) + tiny `taew2_2` (`--tae`), 3 steps lcm, `--flash-attn off,diffusion=on` (sd.cpp docs' small-VRAM example) | as row 9 | row 9 | encode 2.3 s; **224 s/step**; stopped | **rejected: flag** — 4× slower than `auto` on this Mac | `~/Lab/refs/evidence/i2v-2026-12-12/``2-fastwan-flagslow/sd.log` |
| 2026-12-12 | 11. FastWan + tiny decoder (run #3) | as row 10 with `--flash-attn auto` | as row 9 | row 9 | encode 0.75 s, sampling 170 s, decode 7.75 s, **192 s** total | **rejected: not faithful** — the scene jumps after frame 0 and a second rocket appears. sd.cpp docs/models/wan.md: its I2V preset "does not establish reference parity" (the DMD pipeline never consumed an input image) | `~/Lab/refs/evidence/i2v-2026-12-12/``3-fastwan/` (strip.png, fastwan.mp4) |
| 2026-12-12 | 12. FastWan, motion-only prompt (run #4) | as row 11, prompt asks only for motion | as row 9 | row 11 | 0.3 s + 144 s + 5.75 s = **161 s** | **rejected: not faithful** — the same drift; the prompt is not the cause | `~/Lab/refs/evidence/i2v-2026-12-12/``4-fastwan-motionprompt/` |
| 2026-12-12 | 13. FastWan + full VAE per the official template (run #5) | FastWan q6_k, full Wan2.2 VAE with VAE flash off and tiling 256, **9 frames** | as row 9 | row 11 | encode **73 s**, sampling 32 s, decode **> 4 min for 9 frames**, stopped | **rejected: full VAE too slow** on Metal (3D conv) even at 9 frames | `~/Lab/refs/evidence/i2v-2026-12-12/``5-fullvae-diag/` |
| 2026-12-12 | 14. **chosen** (run #6, ADR 0029) | Wan2.2-TI2V-5B Q4_K_M + umt5 Q4_K_M + `taew2_2` (`--tae`, MIT, taehv 9055eee); 480×832, 49 frames, euler, **10 steps**, flow shift 3, CFG 6 with `guidance_schedule=6x4+1x6`, `--cache-mode easycache`, `--flash-attn auto`, seed 1 | the rocket still, prompt = what is in the picture + "stays in place, slow steady camera push-in, same scene throughout" | row 9 (> 65 min) | encode **2.2 s**, sampling **415 s** (EasyCache skipped 4/10 steps), decode **6.2 s**, **442 s** total; peak footprint **5.0 GB** | **met — owner approved**: same rocket, tower and framing; smoke and flames move; a little softer (tiny decoder) | `sdcpp/wan2.2-ti2v-5b-q4` 2.0.0 runs exactly this; `meta.ramGB` 6, `MINUTES_PER_SHOT` 8 (3.7 min a clip-second, estimate from one run). Evidence `~/Lab/refs/evidence/i2v-2026-12-12/``6-chosen-wan-optimized/`; repo copy `evals/i2v/` (README.md, chosen-strip.png, chosen-compare.png). Next: row 8 |
| 2026-12-12 | 15. longer clip + an event prompt (run #7) | row 14's setup at **4 s, 97 frames** | the rocket still, prompt asks for liftoff ("engines ignite … rises straight up off the pad") | row 14 (442 s, faithful) | encode 0.35 s, sampling **1182 s** (EasyCache 3/10; CFG steps 217–271 s, single-pass 102–122 s), decode 13.3 s, **1212 s** total (2.7× row 14 for 2× the frames); peak **5.1 GB** | **failed: fidelity and time** — the launch is done by an invented second rocket, the original ghosts into the smoke, a dark smudge after the midpoint | rule (ADR 0029): gentle motion only, clips 49–73 frames (`frames` max 73), played forward and back; the still's camera move carries the rest of the shot. Estimate = `clipSeconds` over the measured points, not linear. Evidence `~/Lab/refs/evidence/i2v-2026-12-12/``7-liftoff-4s/` |
| 2026-12-12 | 16. looped cinemagraph (i2v #8, ADR 0030) | row 14's setup, 49 frames, seed 1 | the rocket still, prompt = what is in the picture + "stays in place. Static camera, locked-off tripod shot. Same scene throughout" | row 14 (forward-and-back reads as a rewind) | **358 s** total; camera shift **0 px** frame 0 -> 48; seam step **1.9** (an ordinary step); one clip of three had a pop at 37 -> 38 (step 9.0, median 1.6) | **met**: one rocket, no rewind, motion for the whole 8 s shot | `sdcpp/wan2.2-ti2v-5b-q4` 2.2.0: de-glitch (> 3x median), deflicker, colour match, 12-frame seam crossfade (49 -> 37), 2x minterpolate past 3 s (74); compose loops it with the camera move on the clip; one clip per picture. Evidence `~/Lab/refs/evidence/i2v-2026-12-12/``8-loop/` |
| — | 7. quality: first frame is the still, no warping (supersedes row 3) | as row 6 | `evals/i2v/raw.avi` against its still | — | **superseded** by row 14 (ADR 0029): the owner judged the chosen clip faithful by eye; the SSIM first-frame gate was not run | — | no extra model. **Gate (first frame):** `ffmpeg -i evals/i2v/raw.avi -i <still.png> -lavfi "[0:v]trim=end_frame=1,scale=1280:704[a];[1:v]scale=1280:704[b];[a][b]ssim" -f null - 2>&1 \| grep SSIM` → All ≥ 0.90. **Gate (look, owner watches once at full speed, then a still with a person in it):** fail on any face warping or melting, limbs or hands morphing, text or logos appearing, the scene changing identity, a jump at the loop point of a forward-back fill. Fails: first a new row at Q5_K_M or Q6_K from the same repo (Apache-2.0); still failing, routed profiles go `animate: off` until a fix. **Decides:** keeping `hero` the default |
| — | 8. hero vs all on a 1-minute film (supersedes row 4) | `hybrid-fast` end to end, video by `sdcpp/wan2.2-ti2v-5b-q4` | `--animate hero` vs `--animate all` | the same film with `--animate off` | **pending — batch eval**, now with `sdcpp/wan2.2-ti2v-5b-q4` 2.1.0 (ADR 0029 settings, ~2 s clips); expect ~8 min a clip | — | after rows 5–7 pass, exactly row 4's commands and gates (`--project i2v`, off / hero / all, `avs timeline --run <id>` each, then "animate shot 3" in the chat makes only `video-0003`). Also record each `video` unit's `msPerFrame` and `peakMemoryGB` from `avs trace` |
## Does the branded look read, on both shapes? (`look`, report youtube-look Part 1, ADR 0028)

The branded look of `~/Lab/refs/reports/youtube-look.md` Part 1: anime.js in place of GSAP,
a brand kit (`brands/neutral.yaml`) with vendored OFL faces, pill captions in a Short's safe
area, `table-card` / `pill-tag` / `brand-plate`, and a blurred fill for a picture of another
shape. Built code-and-tests only; **no film has been rendered.** Each row is for the one
eval runner, in order, under the lock line
`until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 30; done; trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT`.

Licences, read 2026-12-12: anime.js 5.0.1 MIT (`node_modules/animejs/LICENSE.md`); Poppins
and Inter OFL-1.1, no Reserved Font Name (`compositions/fonts/OFL-*.txt`, sources in its
`README.md`); the three blocks are ours, written after HyperFrames patterns (Apache-2.0,
read not copied). GSAP (free, not open source; its licence's prohibited uses, ADR 0028) is gone from `package.json`.

Measured in `bun run check` (Chrome, 640×360): every block, the new three included, renders
the same twice forwards and holds the same DOM state stepped backwards (`blocks:check`,
`test/scripts/blocks-look.test.ts`); the spoken word alone is on the kit's highlight and the
line inside the safe area at 1920×1080 and 1080×1920, in Poppins (`composition-pill.test.ts`);
the faces load before the first frame (`brand.test.ts`); a 4:3 picture in 16:9 and a 16:9
picture in 9:16 are drawn whole over a blur, a 1920×1088 one fills as before
(`composition-fill.test.ts`); every renderer a profile routes draws 2–4-word pill groups, and a real libass burn puts the highlight on the spoken word above a Short's bottom quarter (`caption-every-renderer.test.ts`). Not measured: anything a person sees in a whole film.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| — | 1. render speed, anime.js against GSAP | `browser/hyperframes` 2.5.0 | the same frozen timeline drawn by both | the render stage's seconds on `main` | **pending — batch eval** | — | the lock line; pick a finished `fast-animated` run made on `main` (GSAP, ≤ 2.3.0) and run `bun run src/cli/index.ts redo render --from-run <id>` here; `avs timeline --run <new id> --json` for the render stage's wall clock. **Gate:** within 10 % of the `main` run's render seconds (frames are screenshots; the timeline library should not show). Slower: profile `seek` before suspecting the faces |
| — | 2. a whole film in both shapes, neutral kit | `fast-animated`, `browser/hyperframes` 2.5.0, `brand: neutral` | pill captions, safe areas | GSAP plate captions | **pending — batch eval** | — | the lock line, then `bun run src/cli/index.ts run fixtures/demo --profile fast-animated --format long` and the same with `--format short`; `avs check-film --run <id>` for each. **Gate (numbers):** no `low_contrast`, `text_clipped` or `caption_over_narrator` above `info`. **Gate (look):** frames at 25/50/75 % beside `~/Lab/refs/reports/ref-style-cards.png` — 2–4 words a line, one word on the pill at a time and on the word being heard, in the Short nothing in the bottom quarter or under the right-hand buttons. **Decides:** whether `neutral` stays `pill` or goes back to `plain` |
| — | 2b. the same on the ffmpeg path, the run_mxkf2akz request | `vertical`, `ffmpeg/kenburns` 1.4.0 (pill from the kit, libass, vendored Poppins) | pills burned by libass | one bare word at a time, ~64 px (run_mxkf2akz) | **pending — batch eval** | — | the lock line, then `bun run src/cli/index.ts run fixtures/demo --profile vertical --format short`; `avs check-film --run <id>`; frames at 25/50/75 %. **Gate:** as row 2, plus the face is Poppins, not a fallback sans (if not, libass could not read the woff2: vendor the `.ttf` beside it); the highlight box sits on the word being heard. **Decides:** nothing more switches |
| — | 3. the new blocks chosen by the director | `motion` corpus, `motion.ts` (script removed 2026-12-26, see git history) | `table-card` / `pill-tag` / `brand-plate` in the motion reference and `find_block` | the corpus's pass rate before this branch | **pending — batch eval** | — | the lock line, then `motion.ts` (script removed 2026-12-26, see git history) (~10 min). **Gate:** pass rate not below the last row of the `motion` section; a brief that lists steps or a plan picks `table-card` or `list-reveal`, never `brand-plate` for content; any `brand-plate` sits in a top corner with an empty label. **Decides:** the reference's wording for the three |
| — | 4. a supplied 4:3 photo in a Short | `fast-animated`, the supplied-images flow | blurred fill | centre crop | **pending — batch eval** | — | the lock line, then `mkdir -p /tmp/fill/images && cp <two 4:3 photos you own> /tmp/fill/images/ && printf 'a walk by the river' > /tmp/fill/topic.txt && bun run src/cli/index.ts run /tmp/fill --profile fast-animated --format short --minutes 0.5`. **Gate (look):** each photo whole, centred, over a darker blur of itself; the Ken Burns move on the sharp picture only; the seam blur-swap unchanged; no hard edge where the blur meets the frame. **Decides:** nothing more switches; `ffmpeg/kenburns` keeps its own `fit` |

## Caption presets the owner can pick from (`captions`, owner feedback on run_mxkhpf9a / run_mxkhw9gg)

The owner on both 9:16 `ffmpeg/kenburns` demos: "this colour highlight is not looking good" —
the active word's box was a flat square lilac (#5b5fef), low (top at the x-height, bottom past
the descenders), over its neighbours, and words were cut at group edges ("-s—and"). Measured
causes: libass sizes a face by its OS/2 win ascent + descent (Poppins: 1.762 em), so `Fontsize 76`
drew a 43 px face; BorderStyle 3 boxes the whole line cell (win metrics), hence low and square;
Whisper split "7.8 km/s—and" into "7", ".8", "km", "-s—and" and a group broke between them.

Now: one layout from the woff2's own advances (equal to FreeType's: H 743, "The rocket" 5471
units) feeds both renderers; three presets (pop, pill, plate) in vivid purple #7c3aed (white on
it 5.7:1; #8b5cf6 left white at 4.2:1); type 5.5 % of a 9:16 height (106 px), 4 % of a 16:9 (43 px);
a cue that starts mid-word joins the word before it.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-12 | libass burn of `presetAss` pill, 540×960 | `ffmpeg/kenburns` 1.5.0 | `\p` pill from the layout | BorderStyle 3 box | pill edges within 2 px of the layout on all four sides; glyph ink padded inside it and within 8 % of the measured width (`caption-presets.test.ts`) | pass | — |
| 2026-12-12 | Chrome, the same groups | `browser/hyperframes` 2.7.0 | words absolutely placed | flow layout | each word's drawn glyph width within 1 px of the layout's at 1920×1080 and 1080×1920 (`composition-pill.test.ts`) | pass | baseline parity is by construction (hhea vs win metrics), not pixel-measured |
| 2026-12-12 | `bun run caption:preview`, 2 runs × 3 frames × 3 presets + 3 × 6 s clips | ffmpeg only | owner preview | — | 60 s wall clock rendering both base films the first time, 12.8 s for all three presets after (cached); the owner picks from the sheets | **owner to pick** | default stays `pill` |
| 2026-12-12 | the pill's height, owner: "taller" | `ffmpeg/kenburns` 1.6.0, `browser/hyperframes` 2.8.0 | ascender line to descender line + 0.12 em each side, from the glyph outlines (woff2 glyf decoded: Poppins 800 ascender 0.789 em, descender 0.276 em, equal to FreeType's) | cap height + 0.1 em (descenders hung out) | libass burn within 2 px of the layout; a pill row clears the other row's letters; `bun run caption:preview` re-rendered | **owner to pick** | accented capitals (À 0.99 em) reach above the pill |


## The clip check recalibrated (`clipcheck`, ADR 0031 addendum)

The first clip check (moving area < 5 % at a 6-grey-level pixel, grey drift > 25) was wrong on
4 of 6 clips of run_mxkyob4g. Measured on 13 labelled clips (`~/Lab/refs/evidence/clip-check-set/`,
`bun run scripts/clip-check-set.ts <dir>`), 64x64 rgb24, kept frames 5-48.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-13 | 13 clips labelled by eye | `sdcpp/wan2.2-ti2v-5b-q4` 2.4.0 | pixel moves at SD > 1.5 (was 6); colour drift (r-g, b-g, first/middle/last) > 7 declines | 9 of 13 match (mist 0 %, lava 2 %, smoke 0 % dropped; orange -> purple kept) | 12 of 13 | adopted | v1-clip5 (shimmering black rock, label drop) measures as much motion as mist/smoke/drips on every measure tried (noise-relative share: mist 2 %; smoothed/residual ratio 1.45 vs mist 1.46; block concentration 1.70 vs 1.30); needs a vision look, not a threshold |

## A Hindi reel in the owner's own words (`hindi`, ADR 0032)

run_mxloujc0, `hybrid-fast`, `short` (1080x1920), `--animate off`, 9 lines of the owner's Hindi
narration (`~/Lab/refs/evidence/hindi/`). Script read verbatim (fixture), 9 beats 1:1 with the 9
lines and 9 English image prompts in one qwen call (48 s), Kokoro `hf_alpha` with `langCode h`.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-13 | run_mxloujc0, 31.1 s, 835 s wall (FLUX 755 s) | whisper-large-v3-turbo, `language=hi`, on the final mp4's audio | narration verbatim, langCode, script words on captions, Noto Devanagari | (qwen Hindi: invented words; voice read Devanagari by English rules) | 8 of 9 lines word for word bar spelling variants (पहार/पहाड़, जिंदगी/ज़िंदगी, मांगना/माँगना); the full-file pass stopped at "कहो मु झाल", but the last 8 s alone transcribe as the whole last line — whisper's long-form tail, not the voice | pass | -14.5 LUFS integrated, -1.4 dBFS true peak; 2 of 9 images drew a person ("face partially hidden" meant the ant's); Hindi word gaps a little wide (advances summed, no shaping) |

## The film's animal in 3D (`subject3d`, ADR 0033)

run_my3nxdil, `hybrid-3d`, `short` (1080x1920), the narration of run_mxm1tbi5 (12 lines of Hindi,
33.9 s) with the topic "a young eagle chick on a high cliff nest learning to fly". Blender 5.2.6,
EEVEE, 864x864, transparent, 36 frames at 30 fps; one fanless M4.

| loop | camera, light | s/frame | peak GB | used by |
|---|---|---|---|---|
| eagle fly | low, dusk-neutral | 0.27 | 1.6 | 8 shots |
| eagle fly | side, day-neutral | 0.24 | 2.3 | 1 shot |
| eagle fly | low, day-neutral | 0.24 | 1.7 | 2 shots |
| eagle fly | low, day-cool | 0.24 | 1.6 | 1 shot |

Peaks are the Blender process's own (`time -l`). A shot costs 10-11 s when its loop is new and
1-2 s when it is reused (the ffmpeg composite); the whole `video` stage took 53 s of a 1354 s
run (images 918 s, beats 250 s, render 50 s). The beats stage took 51 s in run_mxm1tbi5: casting is
1 call of 82 s and 9 repairs of ~8 s, every one because the setting named the eagle.

Looked at, on 20 frames: one eagle, the same in all 12 shots, against a chick, an eagle, a dove and
a man with wings before. Not good yet: it is an adult where the script says chick; it flaps in
front of the nest instead of sitting in it; 11 of 12 shots use the low camera.

Casting (`bun run eval cast`, 25 shots over five films, picture prompts frozen, 3 runs each).
"Before" is the film's own picture prompts: 8 to 11 of the cast shots' prompts named the animal
or a person, which FLUX would then draw behind the model.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-26 | cast | qwen2.5:7b-instruct | caster pack, setting-only rule | - | 22/23/23 | first baseline | shots 2 and 8 of the eagle film left uncast |
| 2026-12-26 | cast | qwen2.5:7b-instruct | a shot whose own picture shows the animal is cast; a repeated place asked again | 22/23/23 | 24/25/25 | better | asked again, qwen returned the same place |
| 2026-12-26 | cast | qwen2.5:7b-instruct | a repeated place gets another light and framing in code | 24/25/25 | 25/25/25 | better | judges who is cast and the words of the place, not camera or travel; says nothing about what FLUX draws. A time of day inside the repeated place ("at sunrise, at dusk") was dropped after this run, by unit test only |

## How long does the eagle film take now? (`speed`, ADR 0037)

The same fixture both times (`eagle-final`, 12 lines of Hindi, 33.8 s), `hybrid-3d`, `short`, `--animate hero`,
nothing reused, under the heavy lock; one run each. Before is run_my3xqnbg, after is run_my4eerln.

| stage | before, min | after, min | why |
|---|---|---|---|
| beats | 2.2 | 6.1 | not changed here; slower, cause not looked into |
| tts, stt | 1.8 | 2.8 | not changed here |
| image | 75.2 | 30.5 | FLUX.2 klein for Z-Image; 13 pictures drawn, not 25 |
| music | 1.2 | 2.0 | not changed here |
| video | 1.3 | 2.0 | 11 Blender shots, no Wan clip, both times |
| judge (clips) | 14.8 | off | `judge: [none]` |
| render | 0.8 | 1.1 | not changed here |
| **total** | **97.2** | **44.5** | 2.2 times faster |

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-26 | run_my4eerln | FLUX.2 klein 4B q4, qwen3-vl:8b | plates judged as plates, klein stills, no clip judge | 97.2 min, 13 redraws, all of cast shots | 44.5 min, 1 redraw, of the uncast shot; all 11 plates passed first time | better | FLUX took about 102 s a still, not the 75 s of `image-ab`; the stills judge still costs about 8 min; the unchanged stages took about 7 min longer together |

Looked at, on 12 frames: one eagle on empty settings, nobody and no other animal in them. The captions cover
the eagle in some shots, and it is still an adult where the script says chick.

## Is Z-Image Turbo a better default than FLUX.2 klein? (`image-ab`, ADR 0036)

`image-ab.ts <provider> <out dir>` (script removed 2026-12-26, see git history): 10 fixed prompts, seeds 100-109, 720x1280,
one model at a time on an M4 32 GB, other builders' tests running beside it, so the times are rough. Time includes the lettering
check; the first still also loads the model. `image-ab-judge.ts` is the picture judge over the results.

| date | corpus | model | change | seconds a still (mean) | peak GB (MLX) | judge: flagged | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-26 | 10 prompts | FLUX.2 klein 4B q4 | 4 steps | 75.4 | 5.33 | 0 of 10 | one seed a prompt |
| 2026-12-26 | the same | Z-Image Turbo q4 | 9 steps (the card's) | 241.0 | 6.66 | 1 of 10 (an eagle older than the chick asked for) | read side by side by the builder, not blind |
| 2026-12-26 | prompts 0, 1, 7, 8 | Z-Image Turbo q4 | 5 steps | 145.3 | 6.64 | 1 of 4 (the same prompt) | four pictures |

Verdict: not worse to the eye, 2-3 times slower. Default on the owner's "not worse" rule; 9 steps in
`hybrid`, 5 elsewhere. FLUX became the default again in ADR 0037, and Z-Image was removed 2026-12-26.

## Can a local model tell a wrong still? (`judge`, ADR 0036)

57 labelled stills from nine films, 21 bad. "Caught" is bad stills flagged; "false" is good stills flagged.

| date | corpus | model | change | passed | caught | false | s a picture | remaining |
|---|---|---|---|---|---|---|---|---|
| 2026-12-26 | 57 stills | qwen3-vl:8b | first wording | 45/57 | 14/21 | 3/36 | 16.4 | the reference confused it (below) |
| 2026-12-26 | the same | qwen3-vl:8b | names features and species | 40/57 | 18/21 | 7/36 | 23.2 | described the reference, not the picture, when one was attached |
| 2026-12-26 | the same | qwen3-vl:8b | reference gets a look of its own | 43/57 | 17/21 | 7/36 | 24.8 | four of the false ones are "same subject" alone |
| 2026-12-26 | the same | qwen3-vl:8b | "same subject" counts only beside a wrong subject; the accepted baseline | 47/57 | 17/21 | 3/36 | 24.6 | a yellow farm chick and a white bird pass as a young eagle |

The wording was tuned on these same pictures, so these are optimistic.

## A music bed from a model (`music`, ADR 0035)

run_mxluh8u1 (a 35.66 s Hindi reel), mixed by the renderer's own graph with
`music-beds.ts` (script removed 2026-12-26, see git history). Files: `~/Lab/refs/evidence/music-2026-12-26/`. Nobody has
listened yet: the numbers say nothing about whether the music is good.

| date | corpus | model | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-26 | the reel three ways, seed 0, calm | `mlx/ace-step-1.5` 1.0.0, `ffmpeg/bed` 1.1.0 | no bed / drone / ACE-Step | no bed: -14.6 LUFS | both beds: -13.9 LUFS, ducked 6.2 dB in speech and 1.4 dB in pauses; voice over bed 17.6 dB (drone), 21 dB (ACE); made in 0.06 s and 51 s with the load | adopted, drone as fallback | owner to listen |
| 2026-12-26 | the same take | ACE-Step 1.5 turbo | torch on the CPU, 256-frame VAE tiles, 1 GB MLX cache | 29 GB peak footprint | 13 GB, the same at 36 s and 150 s | adopted | a 16 GB machine still gets the drone |
| 2026-12-26 | six moods at 36 s, one bed at 150 s | same | steadier prompts, 6 s spare with the dead tail cut, `acompressor` | silent for the last 2 s; 7-12 dB swing (p10-p90 of 1 s levels) with the new prompts alone | music to the fade; 3-5 dB | adopted | the sad bed keeps one 12 dB dip at 15 s |
| 2026-12-26 | the same seven beds, drone as control | whisper-large-v3-turbo | listening for vocals | control: "Thank you." at logprob -0.19 | no bed scored above -0.6, nothing coherent | no clear words | it can miss wordless voices |
| 2026-12-26 | 14 topics, 2 of them the prompt's own examples | qwen2.5:7b-instruct | mood from a list of six | — | 14 of 14 on the list, 0.7-2.7 s each | adopted | "epic" for volcanoes is debatable; the ant topic is calm in English, playful in Hindi |

## Inference audit fixes (`infer`, ADR 0034)

The six fixes of the 2026-12 inference audit (`~/Lab/refs/research/inference-audit.md` §8), each measured on the code before and after.

| date | corpus | script | change | before | after | verdict | remaining |
|---|---|---|---|---|---|---|---|
| 2026-12-26 | run_mxkyob4g, run_mxm1tbi5, run_mxlte2j5: the three mixes, raw -26.1 / -24.2 / -24.6 LUFS | `loudness.ts` | one measured gain and a true-peak limiter instead of single-pass `loudnorm` | -14.5 / -13.9 / -14.0 LUFS, -1.5 dBTP, gain moving through the film | -14.2 / -14.1 / -14.0 LUFS, -1.5 dBTP, one constant gain | pass | two-pass `loudnorm` with `linear=true`, which the audit asked for, went back to dynamic mode on all three |
| 2026-12-26 | flat red `e02020` and green `20c040` through both renderers, read back as BT.709 | by hand | BT.709 converted and tagged | red `f0321c`-`f0321e`, green `14a83d`-`14a93d` | red `df1f1e`-`e02021`, green `1fc13e`-`20c041` | pass | none |
| 2026-12-26 | 17 saved Maya takes of run_mxls9zgc, run_mxlte2j5, run_mxluh8u1, run_mxm1tbi5 (2-11 s); also joined (17-37 s) and joined twice (37-76 s) | `maya-check.py` | whisper check: `condition_on_previous_text=False`, `hallucination_silence_threshold=2`, groups capped at 40 words (about 13 s) | takes CER 1.1 / 2.2 / 4.1 / 2.6 %; joined 0.0 / 3.3 / 4.7 / 36.6 %; twice 64.5 / 4.2 / 16.6 / 48.1 % | takes the same; joined 0.0 / 3.3 / 4.7 / 42.1 %; twice 64.5 / 4.0 / 3.2 / 19.9 % | no change on real takes, mixed on long ones | the takes were never 30-40 s, so the audit's cause was not reproduced. Whisper loses words on some clips past 30 s with either arguments; the word cap is what keeps the check away from that |
| 2026-12-26 | the 49 Hindi lines of the same four runs | `hindi-stt.py` | `hi` captions timed by whisper-large-v3-turbo; English stays on small | 296 of 364 script words heard (81 %); first word off 150 ms median, 860 max; last word 90 / 310 | 343 of 364 (94 %); first word 150 / 660; last word 80 / 440 | pass | the gain is in words heard, not in line edges; edges are against the voice's energy, not a hand-made alignment |
| 2026-12-26 | 20 recorded image prompts, seeds 0-19, one try each (12 scenes, 8 animal pictures) | `positive-prompts.ts` | animal story: ", framed like a wildlife documentary" for ", no people" | 0 of 8 with a person | 0 of 8, same subjects and props | pass, shipped | first try, ", only the animals and their natural world in frame": also 0 of 8, but added herds and cattle and lost the elephant's rope in 2 of 3 |
| 2026-12-26 | the same 20 | `positive-prompts.ts` | image tail without negative words | ", no text, no letters": captions on 1 of 20 by eye, OCR caught it | ", plain clean surfaces, purely pictorial": 2 of 20, OCR caught 1, backgrounds greyed; ", purely pictorial": 2 of 20, OCR caught 2 | fail, old tail kept | 1 against 2 pictures is a small sample; the captioned ones are "cross-section" and "time-lapse sequence" prompts with a narrator in them |
| 2026-12-26 | Wan clips of 4 recorded stills, seed 7: run_mxkyob4g beats 0, 1, 4 and run_mxm1tbi5 beat 2 | `wan-negative.ts` | "new objects" moved from the prompt to Wan's own negative prompt | no new object in 4 of 4; clip check keeps 4; colour drift 6.2 / 2.9 / 1.2 / 3.2 (limit 7); moving area 1.00 / 0.87 / 0.15 / 0.90 (floor 0.05) | no new object in 4 of 4; keeps 3; colour drift 7.5 / 2.6 / 1.1 / 3.1; moving area 1.00 / 0.80 / 0.06 / 0.90 | no visible difference, shipped as the audit asks | the dropped clip flashes grey in both versions, either side of the limit. The lava river moves less and sits just above the floor: if more clips start to be dropped, this is the first thing to put back |
| 2026-12-26 | 5 topics, 3 takes each, 1-minute scripts and their beats, revise off; the packs' own evals over every call | `qwen-sampling.ts`, `eval shot-designer`, `eval narrator` | packs are the one temperature source; qwen's sampling, `num_predict` caps, structured calls at most 0.3 with the schema in the prompt | shot-designer 91/93, narrator 29/30; 72 of 154 lines asked again, 16 left with no usable description; sentence overlap 0.22 mean, 0.39 max | shot-designer 97/97, narrator 30/30; 71 of 155 asked again, 9 with none; overlap 0.26 mean, 0.47 max | pass | overlap a little up (within the spread between takes). Most re-asking is one cause, before and after: in 5-6 of 15 films the reply is one or two items short, and every line is then asked again. Editor, cutter and locator keep the daemon's sampling, untested |
| 2026-12-26 | run_mxls9zgc re-rendered from its frozen timeline, both renderers, default params | `render-upload.ts` | one encode spec: index first, AAC 320k stereo, `-r`, BT.709; the measured gain | Ken Burns: untagged, mono 159 kb/s, index first. HyperFrames: tagged pc/bt470bg, mono 69 kb/s, index last. Both -15.3 LUFS, -1.4 dBTP, LRA 3.3 | both: tv/bt709 throughout, stereo 315 kb/s, index first, -14.1 LUFS, -1.4 dBTP, LRA 4.5 | pass | HyperFrames video 3.1 to 2.3 Mb/s at the same CRF 23: limited range instead of full, no loss seen in a frame side by side |

## Why the 3D eagle looks primitive: three shots, four arms (`shot-ab`)

**2026-12-26 · Blender 5.2.6, EEVEE, 1080x1920, 30 fps, one fanless M4 · `scripts/experiments/shot-ab/`**

Lines 1, 5 and 7 of the eagle reel (the chick sits, it falls, it flies), the same Quaternius eagle and
the reel's own sound in every arm. Videos, sheets and `numbers.jsonl`: `~/Lab/refs/evidence/shot-ab-2026-12-26/`.

| arm | what it changed | rest, 126 frames | fall, 42 | soar, 65 | peak GB |
|---|---|---|---|---|---|
| A | nothing: cut from `eagle-after.mp4` | 11.0 s | 9.8 s | 10.0 s | 1.6-2.3 |
| B | plate drawn low-poly; a shadow on its rock; sun set by eye from the plate; motion blur; an eased arc. Same flap, still camera | 101.6 s | 36.5 s | 63.0 s | 1.89 |
| C | B, and: a folded-wing pose in a nest, a tumble, a held glide; ledge, nest and crag as real geometry; a camera move; the bird partly hidden | 141.4 s | 58.0 s | 73.1 s | 1.98 |
| D | C over the reel's photographs, relit by hand, darker rock, softening and grain | 148.4 s | 58.1 s | 78.3 s | 1.97 |

A's seconds are the reel run's log (one 36-frame loop at 864x864 and the ffmpeg composite), its peak the
range in `subject3d`. B-D are the Blender process from start to exit, 0.81-1.38 s a frame; every frame is new, nothing is
shared between shots. The three stylised plates took 106, 121 and 147 s (Z-Image Turbo, 5 steps), as a photographic one would.
At C's rate (1.17 s a frame) a 34 s reel is about 20 min of Blender, against 53 s today.

**Verdict, by the builder's eye; the owner's is pending. C is best, and acting with contact moved the look most.**
- A to B: the bird stops looking pasted on, and the shadow places it near the rock. It still says "an eagle flaps" three times.
- B to C: the shots tell the line without the sound. This is the largest step.
- D against C: the acting carries over, so D beats A clearly. But the faceted ledge and flat wings sit badly against real rock. Style is the
  second lever, and hand-matched light, blur and grain did not replace it. In the fall the photograph's own nest shows as a second one.

Still wrong in C: it is a small adult with a bigger head, not a chick; the wing is one flat brown; its feet are not
placed on the nest, only hidden by it; a wingtip leaves the frame in the fall and at the end of the soar; two
blur steps show as a doubled edge on the fastest wingtips. A has burned-in captions and B-D have none, so compare the pictures above the captions.

The rig: the eagle has no folded-wing clip, but its bones (5 on one wing, 4 on the other) allow a close pose: swept back 76 degrees, rolled
52, and the wing shortened to half by bone scale. It holds at this size; a close-up would show the crumpled shoulder.

**What a generic shot template must contain**, from this:
1. **An action role as a pose recipe**, not a clip name: rest (folded, look about, look down), fall (tumble, wings out of step), travel (strokes, then a held glide that banks). One rig and one clip gave all three.
2. **Real geometry where the subject touches or passes the scene**: a perch, a ledge, something in front. The plate is only the distance.
3. **A plate in the subject's style**, with the ground's colours handed to the geometry. Style belongs to the film, not the shot.
4. **Named anchors in the setting**: perch, entry, exit, occluder, and which part of the plate is rock. Here they were typed by hand per plate; this is the unsolved part of making it generic.
5. **A camera move tied to the subject's path**, with the plate drawn 1.2-1.6x too large so its edge never shows.
6. **Light read from the drawn plate, not from its prompt**: two of three plates asked for light from the upper left and came back lit from elsewhere.
7. **A framing check**: subject inside the frame and above the captions on every frame. Every first draft failed it.

## Proof shot: Blender's motion repainted by Wan2.1 VACE 1.3B (`vace-proof`)

**2026-12-26 · sd.cpp master-1233-571e42f, one fanless M4 · `scripts/experiments/vace-proof/`**

Would a control video from arm C's scene, repainted by a small local model, look real? **Early sign: with depth as the control, the
bird does and the colours do not. With the colour render as the control, nothing is repainted.** Only quick looks so far (17 frames, 8 steps);
no arm has run at the planned 33 frames and 20 steps. Files: `~/Lab/refs/evidence/vace-proof-2026-12-26/`.

| step | rest | soar | peak GB | result |
|---|---|---|---|---|
| colour control, 33 frames, 480x832, 16 fps | 13.6 s | 14.4 s | 1.6 | good |
| depth control (1/z, white near) | 12.4 s | 13.2 s | 1.6 | good; the plate has no geometry, so its pillar and mountains are black |
| reference still, Z-Image Turbo, 5 steps, 720x1248 | 109.3 s | 159.1 s | 15.4, 15.2 | looks like a photograph; composition close to arm C from the prompt alone |
| VACE i, depth + reference, quick | 980.9 s | - | 6.05 | feathers, a real head and eye, a twig nest; pose, head turn and camera follow Blender; rock burnt orange, sky blown to white |
| VACE ii, colour + reference, quick | 1043.0 s | - | 6.07 | still the low-poly scene, tinted orange; the reference is ignored |

Same seed (7), prompt, CFG 6 and strength 1.0 in both; Comfy-Org's fp16 safetensors, `taew2_1` for encode and decode. 17 frames is the first
1.06 s of the clip, up to the start of the look down. A full arm i was stopped after 2 of 20 steps at about 142-174 s a step, so about 50-60 min a
clip; swap was 13.6 GB in use then. The burnt colour is not explained: few steps at CFG 6 is the first suspect, untested. Arm iii and a lower strength have not run.

`calcuis/wan-1.3b-gguf`'s `wan2.1-vace-1.3b-q8_0.gguf` does not load, though sd.cpp's docs link it. The complete file (SHA-256 as published)
has no `vace_patch_embedding.weight`, the layer the control video enters by.

## A scanned 3D world as the base of a repaint (`real-world`, ADR 0038)

**2026-12-26 · Blender 5.2.6 EEVEE, one fanless M4 · `scripts/experiments/real-world/`, kit in `models/blender/world.yaml`**

Would scanned rock, a photographed sky and a better bird make arm C look real? The owner saw the first try (rigged bald eagle, flat light) and
said no. A museum scan of a golden eagle with a 200 mm lens and a low sun was much nearer; the owner then moved realism to the VACE repaint, so
the look work stopped there and the kit is kept for its layout, camera, motion and depth.

| shot | what was rendered | time | peak GB |
|---|---|---|---|
| rest | all 65 frames, colour and depth, 480x832, 8 samples | 255.0 s, 3.9 s a frame for the pair | 2.51 |
| soar | stills only | - | 3.08 |
| fall | stills only | - | 3.50 |

Other GPU jobs were running, so the seconds are an upper bound. No frame was made at 1080x1920. Files: `~/Lab/refs/evidence/real-world-2026-12-26/`.

- **Not checked:** the fall's start was moved clear of the ledge after its last still, and that has not been looked at. No depth has been made for the soar or the fall since the bird's centre was corrected.
- **For the repaint:** the bird is a clean silhouette in the depth, but with a 200 mm lens it is almost one grey (the lens makes everything near 14 m); its feathers and folds are not in it. The far ridges are black.
- **Cycles:** one still at 96 samples was stopped unfinished after 4 min 10 s.


## MapAnything: one drawn picture becomes a street the camera can move through (`tools3d`)

**2026-12-26 · one fanless M4, 32 GB · `scripts/experiments/tools3d/` · nothing in the studio uses it yet**

`facebook/map-anything-apache` (Apache-2.0, 4.9 GB) runs on MPS as shipped. Input: FLUX.2 klein's rainy street, 720x1280. Its depth becomes
one stretched mesh with the picture as texture; Blender moves a camera through it for 3 s. Files: `~/Lab/refs/evidence/tools3d-2026-12-26/`.

| step | seconds | peak GB |
|---|---|---|
| picture to depth, point cloud and mesh | 30.1, of which 23.5 is loading and 3.4 the depth itself | 8.31 |
| push-in of 1.5 m, 72 frames, 480x846, EEVEE | 14.9 (49.9 at EEVEE's default 64 samples; 16 here and below) | 1.90 |

Depth reads as a street: 2.4 m at the 5th percentile, 6.6 m at the median, 17.7 m at the 95th. There is no true size to check it against, since the picture is drawn.

- **Depth is small**: 294x518 whatever the picture's size. Edges are only that sharp; the texture keeps the full picture.
- **The sky is not masked**: the model kept 100% of the pixels and gave the sky a depth of its own, like a ceiling. A larger move would show it.
- **Nothing is behind anything**: the mesh stretches where the camera uncovers a gap, so this suits a short move, not a walk round.
- The estimated lens is off centre, with slightly unequal focal lengths. A camera that ignores that shows a bare strip in frame 1.

**How far the camera can go.** Same scene, 72 frames each, 1.83-1.90 GB. Hole is empty picture; stretched is surface spanning a depth jump over 10%.
Both are the worst of five frames; the two fitted pans were also checked on all 72 and have no hole.

| move | seconds | hole % | stretched % | what shows |
|---|---|---|---|---|
| push-in 3 m | 20.8 | 0 | 3.4 | smears beside a chimney and on the right shopfront |
| orbit 10 degrees either side, around 6.6 m | 20.9 | 12.1 | 3.5 | empty side edges and lower corners, warped windows |
| truck 1 m either side | 17.7 | 34.1 | 2.4 | one whole side empty, torn edges |
| pan 5 either side | 18.1 | 14.1 | 1.0 | an empty band |
| pan 10 either side | 17.3 | 27.6 | 1.0 | an empty band |
| pan 20 either side | 16.2 | 53.2 | 1.1 | over half the frame empty |
| **pan 5, lens tightened from 38 to 28 degrees** | 17.4 | **0** | 1.3 | nothing |
| **pan 20 in a new 16:9 picture, 21 degree lens** | 17.3 | **0** | 1.5 | nothing; a closer view, and a different street |

- **A pan fails at the picture's edge, not in the 3D.** The portrait picture spans 38 degrees and the camera already sees all of it, so any pan at that lens shows a hole.
- **A wider picture is not enough alone; the lens must fit inside it.** The 16:9 picture (1536x864) spans 68 degrees, but a 9:16 frame at the first lens is taller than it is.
  `fitted()` in `blender.py` works out the widest lens with no hole. At 21 degrees the frame uses only part of the picture, so it is enlarged and softer.
- The wide picture cost 179.9 s and 16.8 GB to draw with FLUX.2 klein, and 21.3 s and 8.31 GB for its depth. It is the first picture's seed with a prompt
  asking for a wide view, not an outpaint: same mood, other shops, and gibberish on the shop signs.

## SHARP against MapAnything on the same street (`sharp`)

**2026-12-26 · one fanless M4, 32 GB · `scripts/experiments/sharp/` · nothing in the studio uses it**

Apple's SHARP (`apple/ml-sharp` at aed6527) turns one picture into 1.18 million 3D Gaussians: soft coloured blobs, in two layers, instead of MapAnything's one
stretched mesh. **Its weights are for non-commercial research only** (`sidecars/NOTICE.md`), so this measures it; it cannot ship in a paid video.
Same picture, camera paths, size and length as the section above. Files: `~/Lab/refs/evidence/sharp-2026-12-26/`, a contact sheet per move and side-by-side videos.

| step | MapAnything | SHARP |
|---|---|---|
| picture to 3D, whole process, one run each | 30.1 s, 8.31 GB | 28.2 s, **15.95 GB** |
| of which loading the model / running it | 23.5 s / 3.4 s | 8.3 s / 12.6 s; the rest is start-up and writing the file |
| one 3 s clip | 14.9-20.9 s, 1.9 GB (Blender) | 11.2-11.7 s, 1.38 GB (`render.py`) |

SHARP's own renderer needs CUDA. `render.py` draws the Gaussians with OpenGL on the Mac's GPU, at three times the size and averaged down, and blends in linear light as
SHARP does. `render.py check` compares it with a slow reference written in numpy: worst difference 0.006 of full brightness.

**The two disagree about size.** SHARP puts the street 1.7 times farther away (median ratio, nearer than 16 m), so the same metres are a smaller move in its scene.
The last column stretches the path by 1.7, so both pictures change by about as much: that is the fair one. A pan has no distance in it, so it needs no stretching.
A hole is magenta: no mesh, or Gaussians covering under half of the pixel. Each figure is the worst of five frames.

| move | MapAnything hole / stretched % | SHARP hole % | SHARP hole %, path x1.7 |
|---|---|---|---|
| push 1.5 m | 0 / 1.9 | 0 | 0 |
| push 3 m | 0 / 3.4 | 0 | 0.5 |
| pan 5 | 14.1 / 1.0 | 1.5 | - |
| pan 10 | 27.6 / 1.0 | 14.1 | - |
| pan 20 | 53.2 / 1.1 | 39.7 | - |
| truck 1 m | 34.1 / 2.4 | 6.6 | 20.7 |
| orbit 10 | 12.1 / 3.5 | 0.2 | 4.4 |

- **SHARP looks better on every move.** Window frames, doors and the far roofs stay straight where MapAnything's bend; the smears by the chimney and the right shopfront are gone.
- **It paints a little past the picture's edge**, about 5 degrees each side: a blurred, dark, plausible wall. That hides a small pan; it is not detail, and it frays into blobs beyond that.
- **It tears where MapAnything smears.** On the stretched push, orbit and truck a thin gap opens beside the near building and in the window frames. Over black it reads as a dark line.
- **A pan of 10 or more still needs a wider picture or a tighter lens**, exactly as with MapAnything.
- **A miss on the way:** the first stretched 3 m push went solid dark in its last frames while the hole count said 0%. Gaussians beside the lens were drawn screen-wide. They are now
  skipped (nearer than 0.2 m, or 1.3 times outside the view), as the original 3DGS rasteriser does, and `check` covers it.
- One picture only, judged by eye. SHARP assumed a 30 mm lens (38.9 degrees across; MapAnything estimated 38).

## The repaint as a provider (`repaint`, ADR 0039)

**2026-12-26 · sd.cpp master-1233-571e42f, one fanless M4 · `scripts/experiments/repaint/run.ts`**

The kit's `rest` shot whole, through `sdcpp/wan2.1-vace-1.3b-repaint`: FLUX still from the shot's `picture`, depth from Blender at 384x672,
4 steps with the Self-Forcing LoRA, two windows of 33 frames. Files: `~/Lab/refs/evidence/repaint-2026-12-26/`.

| run | still | 33 frames (2 s) | 65 frames (4 s) | peak GB | result |
|---|---|---|---|---|---|
| rest, decoder tiled in time | 86 s | 291 s | 554 s, 571 s with Blender's depth | 9.28 | looks like a photograph in the still's look, pose and head turn follow Blender; **contrast flashes darker at frames 12 and 24 of each window** |
| rest, decoder tiled in space | kept | 374 s | 756 s, 804 s with Blender's depth | 9.31 | **pass**: no flash (change between frames 7.6 grey levels on average, 10.3 at most, against 20) |
| soar | 87 s | 274 s, 323 s with Blender's depth | - | 9.16 | **fail**: a convincing sunrise, crag and wingbeat, and the bird flies backwards |
| soar, head and tail marked, direction in the prompt | kept | 373 s, 451 s with Blender's depth | - | 9.18 | **pass**: head in front, tail fanned behind, in all six frames zoomed into; no flash (5.4 grey levels on average, 7.9 at most) |

The second `rest` shared the machine with a full `bun run check` for part of its time; 274-291 s a window is the quieter figure.

- **The flash was the decoder's tiling, not the model.** The mean change between frames jumps from about 8 grey levels to 20 at exactly the frames where a new time tile starts; the untiled 17-frame clip of `vace-proof` has none. It is now tiled in space.
- **The join holds.** In the fixed clip the change across it is 10.0 grey levels, against 8.2 to 9.4 just before and the clip's highest of 10.3: the carried frame keeps pose, light and background.
- **The face softens** while the head turns towards the camera: the depth of a head at 200 mm is one flat grey, so nothing tells the model where the beak is.
- **`soar` put the head on the tail.** In depth the bird is a small flat silhouette whose fanned tail looks more like a head than its head does (`soar-head-on-the-tail.png`). Seen small it passes; only a zoom beside Blender's colour frames shows it. Fixed by marking the depth, head white and tail faded, and by naming the direction in the prompt; same still, same seed (`soar-marked/zoom-control-new-old.png`). Both changed at once, so which of them did it is not known. Still soft: the wing in front of the crag as it comes out.

## The repaint on a free Colab T4 (`colab`)

**2026-12-26 · Tesla T4 15 GB, driver 580.82, sd.cpp `bebb0a4` with CUDA · `scripts/colab/repaint.sh`**

`vace-proof`'s `rest` depth and reference, 480x832, 4 steps with the Self-Forcing LoRA. Files: `~/Lab/refs/evidence/colab-2026-12-26/`.
The 65 frames are the 33 forwards and then back, to find the memory limit. "Render" is the whole step, with the weights loaded again.

| run | setup | render | of which sd-cli | result |
|---|---|---|---|---|
| fresh VM, 17 frames | 154 s | 65 s | 60 s | byte-identical to the one-off test before it (62 s; the Mac 332 s) |
| same session, 33 frames | 17 s | 94 s | 88 s | clean: the head turns and bows with the depth |
| same session, 65 frames, decoded whole | 28 s | 190 s | 182 s | **fail**: decoding wants 18 GB, so sd-cli tiled in time by itself and exited 0; it flashes dark (20.7 grey levels at frame 24) |
| same session, 65 frames, decoded in 384 px tiles | 13 s | 190 s | 180 s | **pass**: no flash (7.6 grey levels between frames on average, 9.0 at most), no seam seen in five frames |

- **Above 33 frames at 480x832 the script tiles the decoder in space**, as the Mac does, and a film that sd-cli tiled in time is refused.
- **Setup is the uplink.** The 8 GB of weights reach the VM in about 80 s; the 83 MB `sd-cli` took 141 s from the Mac, while the line swung between 26 KB/s and 1.1 MB/s.
- **The prebuilt `sd-cli` ran on every VM it reached**, so the build on the VM was never needed and is untested.
- **The `colab` CLI (0.8.1) was the weak part.** Before the 154 s run, three fresh ones failed: a socket closed as a step began, 16 MB uploads stalled, and four uploads at once starved each other. Later two calls
  hung for minutes on an idle VM, one of them where the CLI's own `--timeout` does not reach. So the script sends 4 MB parts two at a time, keeps those that arrived, and takes a minute of silence for a lost connection.

## Sculta instead of Blender for a whole shot (`sculta`)

**2026-12-27 · Sculta 0.5.1 (GPL-3.0-or-later, commit `6b63c235f32a2a57ebeb0b914f04cd6b4e669208`) · one fanless M4 · `scripts/experiments/sculta/` · not adopted: Blender stays**

The jumper's `setup` shot, 48 frames at 24 a second, 480x832, made in Sculta alone: set, foam, both children, acting, camera and render.
Files: `~/Lab/refs/evidence/sculta-2026-12-27/` (`blender-left-sculta-right.mp4` and the still of frame 24).

| | Blender 5.2, EEVEE | Sculta |
|---|---|---|
| 48 colour frames, program start included | 29.5 s | 11.3 s, drawn at 960x1664 and scaled down; three processes at once |
| largest resident size | 859 MB | 221 MB (the largest single process) |
| Claude output tokens in the calls that wrote the scene | 78,300, for all six shots | 12,100, for this one and its runner |
| rigged character | plays on its 65 bones | **bones and weights dropped without a warning**: a T-posed statue |
| the 43-clip animation library | plays | **dropped without a warning** |
| depth and mask for VACE | yes | **none**: only shaded, section, wire and scale pictures |
| lights and cast shadows | any | **one fixed studio rig, no cast shadows with a free camera** |

- **It cannot replace Blender here.** The repaint is steered by a depth picture, and Sculta has none. That alone decides it.
- **Animation is a script run again for each frame**, with `t` put in front. There are no keyframes, bones or skinning, so every joint is worked out by hand and
  the children are jointed puppets of tubes and balls. Their timing follows the Blender scene; their bodies and weight do not match it.
- **The picture is a CAD preview**: the coral and mint wash out where they face up, nothing throws a shadow, so the children do not sit on the platform, and thin
  dark lines run along the seams. `smooth(180)` did not remove them. `--aa` is refused together with `--camera`.
- **What was good**: the set came out right the first time, the camera matches Blender's by eye, and one test frame took 0.2-0.3 s.
- **Safety.** The build script only compiles the C files in the repo, and only with the `jpeg` feature, which is off. All dependencies come from crates.io. A search of
  the CLI's code found no network use; it can start a local Blender, for `.blend` and `.fbx` files, and `node` and `npm` to ask their versions (`doctor`). Neither its installers nor its agent set-up were run.
- **The token counts are not like for like.** Blender's bought the other five shots, clothed rigged bodies, flying foam, depth and masks; Sculta's a rougher version of one shot,
  written with Blender's numbers for the set, camera and timing to copy from.
- **Not tried:** a Sculta set exported to GLB and loaded into the Blender scene, the first idea before the question became the whole shot.

## Colab set-up without the Mac's uplink (`colab-setup`)

**2026-12-27 · Tesla T4, high memory · sd.cpp `f59e0ce`, the official CUDA 12 build, against our own `bebb0a4` · `scripts/colab/run.sh`**

The same H3 shot (39 frames, 352x608, same seed) on a fresh VM. Files: `~/Lab/refs/evidence/colab-setup-2026-12-27/`.

| | `sd-cli` sent from the Mac | `sd-cli` from GitHub |
|---|---|---|
| set-up | 481 s | **276 s** |
| waiting for a T4 | 144 s, two refusals in it | no refusal |
| `sd-cli` | 278 s for 83 MB | 1.18 GB in 51 s, unpacked in 25 s, beside the weights |
| weights, 32.3 GB | 249 s, a lost connection in it | 230 s |
| job | 332 s | 335 s |

- **The picture is the same**: SSIM 1.000000 over all frames, and the same peak of 14,379 MiB.
- **About 93 s of the 205 s saved is luck**: the first run was refused a T4 twice.
- **`hf-xet` was no faster than curl** (`HF_XET_HIGH_PERFORMANCE=1`, no token): the 13.1 GB text encoder took 159 s to arrive, against about 100 s by curl on
  2026-12-26. One run each, on different VMs. It was taken out again.
- **The check was 71 s of the last file's 230.** `sha256sum` takes half as long as `shasum` there (1.7 s against 3.3 s for 0.6 GB), and is used now. **Not yet run
  in a whole set-up.**
- **Google Drive was not tried**: 32.3 GB is more than the free 15 GB, and mounting may ask for consent in a browser.

## Kaggle as a free GPU (`kaggle`)

**2026-12-27 · Kaggle CLI 2.2.6, asked for `NvidiaTeslaT4` with the internet on · `scripts/kaggle/run.sh --check`**

| run | queued | whole | GPU | internet | GPU hours used |
|---|---|---|---|---|---|
| a probe by hand | under 11 s | 57 s | none: `nvidia-smi: command not found` | none: `curl` exit 6 | 0.00 of 30 |
| `run.sh --check` | 5 s | 62 s | none | none: name resolution failed | 0.00 of 30 |

- **The account is given neither, and Kaggle does not say so.** The push succeeds, the stored kernel reads `enable_gpu: true`, `enable_internet: true`,
  `machine_shape: NvidiaTeslaT4`, and the quota shows 30 hours. Only a kernel that looks for itself finds out. An unverified phone number is the likely
  reason, not a proven one.
- **The machine it did give**: 4 CPUs, 31 GB of memory, 20 GB in `/kaggle/working`, ffmpeg, Python 3.13.
- **Not run**: the H3 preview at 352x608 (Colab: 771 s, on a T4 with high memory, sd.cpp `bebb0a4`, the binary we would send), the download time of the weights,
  and any other job on Kaggle. Nothing was uploaded. Whether H3 fits in 31 GB of memory is open.

## The brain on a Colab GPU (`colab-brain`)

**2026-12-26 · Colab Pro, Ollama 0.31.1, Qwen3.5-35B-A3B UD-IQ4_XS, window 16384, thinking off · `scripts/colab/brain.sh`**

Two prompts, asked from the Mac through the tunnel: a shot list as JSON (p1) and a Blender script (p2). The Mac's figures are the owner's, from the same
weights and prompts. Files: `~/Lab/refs/evidence/colab-brain-2026-12-26/`.

| run | `up` | p1 | p2 | tokens/s | on the GPU | units an hour |
|---|---|---|---|---|---|---|
| Mac M4 | - | 40 s, 20 of them loading | 18 s | 24 | all | - |
| T4, model made from the GGUF file | 689 s | 111 s | 37 s | 9.9, 12.9 | 78% | 1.32 |
| the same, asked again | - | 39 s | 36 s | 12.5, 12.8 | 78% | 1.32 |
| T4, model pulled by Ollama | 476 s | 114 s | 39 s | 9.7, 12.5 | 79% | 1.32 |
| L4, tried twice | - | - | - | - | - | none to be had |

- **A T4 is half as fast as the Mac.** Ollama reports 41 of 41 layers on the GPU, and 21% of the bytes on the CPU: it leaves expert weights there. The first question then waits
  62 s for them to come off the disk.
- **Pull, do not create.** Made from a GGUF file, the model is written out again in full, about 6 minutes. Pulled from Hugging Face by Ollama itself it is not.
- **One GPU session at a time on Colab Pro.** With a T4 up, an L4 and a second T4 were both refused within seconds ("precondition failed"). With nothing up, the L4 failed
  differently, "503" after 3 minutes, and a T4 came in 5 seconds: that one is capacity.
- **Thinking has to be turned off in every call.** Ollama uses its own chat format for this family and ignores the model's template; without `think: false` 200 tokens went by with no answer.
- **The VM ended itself** 5 minutes after its last answer, as told (15 is the default), and the studio's next call was answered by the Mac: 13 s with a cold load, where the T4 had taken 3.

## Wan VACE through ComfyUI (`comfy`)

**2026-12-27 · ComfyUI v0.50.0 (`908b255`), torch 2.16.0 on MPS · the same fanless M4 · `workflows/comfy/wan2.1-vace-repaint.json`**

The jumper's run-up: its first 17 depth frames, one reference and prompt, 4 steps, no CFG, the same weight files. One run each, one at a time under the heavy lock.
Files: `~/Lab/refs/evidence/comfy-2026-12-27/` (`compare-comfy-left-sdcpp-right.png`).

| | ComfyUI | sd.cpp (`vace_window.dgl`) |
|---|---|---|
| 384x672 | 113 s, plus 33 s to start the server the first time | 127 s, program start included |
| 480x832 | 257 s, plus 4 s to start it again | 255 s |
| peak footprint, 384x672 / 480x832 | 16.4 / 19.4 GB | 8.9 / 9.1 GB |
| unevenness of motion between frames (1.0 is steady) | 1.07 / 1.09 | 1.13 / 1.17 |
| the set | cream wall, yellow posts and block colours as in the reference | wall turned orange, posts or trim turned blue |
| the boy | hood up, or yellow curls: **wrong** | brown curls as in the reference |

- **No reason to move the repaint.** The time is the same and the memory about double. ComfyUI is kept for models sd.cpp does not run.
- **The looks are one seed each**, and a seed does not mean the same noise in the two programs, so they are not a verdict on quality.
- **sd.cpp was faster here than the 332 s of `vace-proof`** at the same size and length. Another shot on another day; why was not looked into.
- **Wan2.2 5B image-to-video needs its size.** The run-up still, 17 frames. At 288x512 the picture broke up with the stock settings (shift 8, uni_pc, 20 steps, 326 s) and with sd.cpp's
  (shift 3, euler, 10 steps, 210 s), with the full decoder too (191 s); the clip check refused the first. At 480x832 with sd.cpp's settings (450 s) the children and the hall hold, with a woven texture and smeared arms by the last frames.
  A calmer prompt at the same size (455 s) gave a clean clip whose colours drift, and **the clip check refused that too**. sd.cpp's guidance schedule (CFG 6 for 4 steps, then 1), made with two samplers, lost the first frame to noise (388 s).
  So `comfy/workflow` runs from server start to verdict on the Mac, but **no real clip of it has passed the check yet**: `sdcpp/wan2.2-ti2v-5b` stays the provider for this model. The workflow ships with the one-sampler settings.
- **Not run: a FLUX.2 klein still.** Our copy is in mflux's own format, which ComfyUI does not read, so it needs a new download over 1 GB, for which the owner's yes is needed.
- **Not run: `h3-reference`, `h3-depth` and `ltx2.5-layout-to-render`.** On hold (owner, 2026-12-27) until H3 in sd.cpp fails to give one clean jump that holds across cuts. They need a Colab GPU, and LTX a Hugging Face account that accepted its licence.

### The film look on an H3 take (`film-look`, ADR 0042)

**2026-12-27 · the Mac's CPU, shared with three other builds (load about 60)** · b-h3's `flash-352x608.mp4`, 175 frames with sound. Files: `look/` in the same folder (`sheet.png`: before above, after below).

| | before | after |
|---|---|---|
| frames, length | 175, 7.29 s | the same, and the sound is kept |
| time | - | 51 s, plus 140 s to start ComfyUI (4 to 33 s on a quiet Mac) |
| unevenness of motion between frames (1.0 is steady) | 1.14 | 1.13 |
| change between frames, whole picture / top strip | 7.49 / 1.76 grey levels | 8.34 / 2.49: the grain |

Kodak Gold colour at a third of its strength, weak halation, fine grain: a little warmer, with visible grain on flat walls; faces and outlines are unchanged. The upscale has not run yet: it waits for a Colab GPU.

## MiniMax H3 against our own reel (`h3`)

One A/B on a Colab T4 High-RAM with stable-diffusion.cpp: full H3 (ref2va pruned Q4_K_M) with the 8-step turbo LoRA, from two character sheets and a hall picture. Scripts: `scripts/experiments/h3/`.

| Clip | Size | Seconds | Units | What came out |
|---|---|---|---|---|
| turbo, first prompt | 352x608, 7.3 s | 774 | 0.47 | characters right; she jumps twice, and dives forward |
| turbo, prompt v1b | 480x832, 7.3 s | 1572 | 0.95 | best: one jump, a real backflip, one landing |
| turbo, three reel clips | 352x608, 7.3 s each | 727-736 | 0.44 each | same characters in all three; two of them break in the action |
| turbo, one spoken line, two ways | 352x608, 5.2 s each | 518, 534 | 0.32 each | mouth follows the sound (r 0.72 and 0.68) |
| HyperFlow 6 steps | 352x608, 7.3 s | 460 | 0.28 | faster, bodies worse in the flip |
| HyperFlow, our blockout as reference video | 352x608, 7.3 s | 1159 | 0.70 | exact motion and cuts, and it copies the blockout's plain look |

Peak VRAM 13.3-14.6 GB. The session cost 5.69 units in all.

- **Verdict: H3 beats our Blender-and-repaint reel** on faces, light, acting and the flip in its best clip. Ours keeps the story order exactly and moves more evenly (pulse 1.02 against 1.18).
- **Fast action is a lottery.** One of three full-H3 flips was right. One grew a second pair of legs for 0.8 s.
- **Saying where a shot ends helps, and is not enough.** She still ran into the pit in a clip whose prompt forbade it.
- **Give it a hall picture with nobody in it.** Ours showed the girl in the pit, and a second girl stood in the pit for 1.7 s.
- **An audio reference is not played back.** H3 speaks the line again, so an exact voice has to be put in afterwards.
- **Look for near-repeated frames** (`repeats.sh`): every 4th frame in the first 2 s of the 480x832 clip. Cause unknown.
- **Not tested:** 20 steps without turbo, 768p, the ControlNet, a depth blockout, the four-shot v2 prompt on full H3. An A100 and an L4 were both refused.

## Two characters talk (`dialogue-3d`, ADR 0044)

One 2-shot exchange, 2026-12-27: Juno, "Pim, watch this!", and Pim, "Wait, is it deep enough?". Turbo, 352x608, 141 frames (5.9 s) a shot, one take each, on a Colab T4 High-RAM.

| | Seconds | Kept after the cut |
|---|---|---|
| Set-up (weights and binary) | 459 | |
| Juno's shot | 549 | 1.6 s |
| Pim's shot | 612 | 1.9 s |

The run took 28 min and 0.71 units (89.22 to 88.51), session stopped at the end.

- Each is alone in their shot, looks like their sheet, and their lips move with the line. Checked from frames and levels: nobody has listened, and no speech recognition was run.
- **H3 said Juno's line twice**, at 0.35 s and 4.35 s, with her lips both times. The cut keeps one.
- **A second Pim stood behind him in the first frames.** The cut takes them off too. The place picture shows both children, which is the likely cause.
- Pim's line starts at 4.0 s, later than in the two clips before (2.9 and 3.3 s).
- A click 0.4 s after Pim's line was taken for speech and kept his shot 0.5 s too long. Fixed: a sound under 80 ms with nothing close to it is left out.
- The framing is wider than the medium close-up asked for, most of all on Juno.

## The brain in every place (`brain-everywhere`, ADR 0045)

**2026-12-27 · Qwen3.5-35B-A3B on the Mac, window 16384, thinking off · against the 7B it replaces**

One film asked for in the chat, "how volcanoes erupt", 30 s, `hybrid-fast` (run_my4xl91p), beside the 7B's film of the same topic, length and profile (run_mxl1pfns). One run each.

| step | 7B | brain |
|---|---|---|
| shape, mood and era, from the message to the run's start | era alone 6.7 s | 14 s, with the load |
| script: outline, two sections, one expansion | 31.4 s | 16.4 s |
| beats, one line asked again | 48.1 s | 25.3 s |
| ambient, first picture, with a load | 8.7 s | 54 s, not a clean number: another session was loading models |

- **One load for the brief, script and beats.** It stayed loaded across them and was gone before the voice began. The ambient question comes after the pictures and loads it again.
- **The load is 1.8 to 2.0 s when the file is still in the Mac's cache** (asked twice, after an unload); the 19 s known from before is a load from disk.
- The film: 30.7 s, six pictures that match their lines, checked by eye on one frame each. The whole run took 18 minutes, 16 of them pictures and the picture judge, with another session on the same GPU.

| corpus | 7B | brain |
|---|---|---|
| locate, 3 runs of 30 | 26/26/26 | **27/27/27**, 793 s for 1049 s |
| edit | 15/15/16 of 20 | **17 of 20**, one run |
| clip-edit | 22/23/23 of 30 | **27/27/27 of 30** |
| narrator, shot-designer | 30 of 30, 97 of 97 calls | 2 of 2, 2 of 2: this one film's calls |

- **At first the editor refused everything, 0 of 7.** The schema made no field required, so the grammar let the brain write `{"tool":"propose_edit"}` and stop. `answerGrammar` (`src/core/answer-grammar.ts`) now sends one branch per legal answer, with the fields the tool's own input requires: edit 17 of 20, clip-edit 17 of 30.
- **Then the cutter picked the wrong op**: a trim for a dip to black, `cut_words` for picture-in-picture. The ops came back with their fields in alphabetical order, so `clip` was written before `op`. Changed together, so not told apart: the op is now the key (`{"split": {…}}`), `audio` must say its level, and the prompt has a line per op and two more examples. clip-edit 27 of 30, four runs alike.
- Still failing, the same three each run: a quoted line the list shows cut short, "split it and put the drone in between", and an order of three clips where one already in place is moved too.
- Edit still fails on "too much zooming" and "cut it down, it's too long" (asks), and "make the opening hold still". About 21 s a request at the median, 11 s for a clip edit, on a Mac other sessions were using.
