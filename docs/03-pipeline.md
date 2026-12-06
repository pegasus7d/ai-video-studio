# 03 — Pipeline

*How a run executes. Read `01-architecture.md` for the seams first.*

`src/pipeline/` is three files: `topo.ts` orders the stages, `resolve.ts` turns a stage
plus a profile into something runnable, `run.ts` runs the DAG.

---

## One pass, per stage

```
topo-sort stages by their own `upstream`
for each stage:
  resolve the provider chain from the profile
  plan() work units from upstream artifacts
  for each provider in the chain, while units remain:
    skip it if isAvailable() says no, printing why
    drop units already fresh in the manifest
    take a Governor lease, run the rest, persist each result as it arrives
    carry failures to the next provider
  reduce() if the stage defines it
```

Stages run **sequentially**. Nothing overlaps, which is why a plain mutex is enough for
the Governor today.

---

## plan() must be deterministic

A stage derives its units from upstream artifacts. The same upstream must produce the
same `unitId`s every time, because **resume matches units by id**. A split that wobbles
re-runs everything and looks like a cache that does not work.

Unit ids are zero-padded (`beat-0007`) so they sort the way they run.

`plan()` also builds each unit's `inputHash` through `unit()`, so every stage hashes its
input identically. A stage hashing differently would silently break resume for itself
alone — which is exactly the kind of bug nobody finds.

---

## Freshness, and why there is no invalidation

A unit is fresh when the manifest holds an **ok** artifact whose identity matches:

```
projectId · formatId · stage · unitId · inputHash
providerId · providerVersion · paramsHash · seed
```

A stored **error** is not fresh. Resuming past a failed unit would ship a video with a
hole in it.

Nor is a row whose **files are gone**. Freshness checks that every recorded path still
exists: deleting `artifacts/` once left the manifest claiming everything was fresh, and
a run reported "14 reused, done in 0.1s" having written nothing. Resume is a promise
about output, not about rows.

The cascade is Merkle-style and needs no bookkeeping. An artifact id *is* the content
hash of its identity; regenerate an image and its id changes, so `compose`'s `inputHash`
changes, so `compose` and `render` go stale on their own. There is no invalidation code
anywhere in this repo, by design.

---

## The Governor holds one lease per batch

Not per unit. The model loads once, stays resident for the batch, and unloads at the
stage boundary — which is what makes batch-by-model a kernel property rather than each
provider's problem (ADR 0004).

`heavy` providers are serialised against each other; light ones are not. `load()` runs
before the body and `unload()` always runs after, including when the body throws: a model
that outlives its lease is the failure the class exists to prevent.

A provider needing more than `totalGB - reserveGB` is refused outright, with the budget
in the message.

---

## Results persist as they arrive

`run()` yields per unit and the pipeline writes each row immediately. A crash costs the
unit in flight and nothing else.

This is not theoretical. A run that died at `compose` had already persisted 8 TTS and 8
STT artifacts; the retry reused all 16 and finished in 1.2s instead of re-running two
models.

Each pass records its own provider in the artifact's identity **and in its paths**, so a
fallback cannot overwrite the output of the provider before it.

---

## Failure stops the run

When units remain that no provider in the chain could produce, the stage fails and the
run stops — downstream has nothing coherent to plan from. Everything already persisted
stays, so the next run resumes from there.

`avs trace --failed` lists what failed; `--unit <id>` shows its identity, error and
lineage.

---

## What a run records

| Table | |
|---|---|
| `artifacts` | what exists, from what input, by which provider |
| `run_artifacts` | what a run USED, produced or reused |
| `stage_runs` | per stage: planned, reused, produced, failed, wall clock, `seq` |
| `runs` | what the run was ASKED for — topic, sources, length, profile, seed |
| `llm_calls` | every prompt and response, with its purpose |

`runs` exists because `avs redo` needed it: the topic and sources were hashed into
`inputHash` but stored nowhere, so no run could be replayed. `stage_runs.seq` records
execution order rather than deriving it from `startedAt` — mock stages finish inside a
millisecond and ties broke arbitrarily.

## What is not here yet

Thermal pacing, eviction, budget accounting across concurrent light leases, and Ollama
`keep_alive: 0` (ADR 0006 — no Ollama provider exists yet to need it). `06-build-order.md`
defers them on the grounds that one model per stage, sequentially, is already safe on
16 GB. That reasoning holds exactly as long as nothing overlaps.
