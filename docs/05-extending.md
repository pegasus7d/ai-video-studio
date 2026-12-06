# 05 — Extending

*What to run, and where the new thing goes. The details live in `02-providers.md`
(models), `04-config.md` (profiles and formats) and `07-conventions.md` (the rules).*

The test of this architecture is that none of the below touches `src/core/` or
`src/pipeline/`. If your change does, something has leaked — say so rather than widening
core quietly.

---

## A new model behind an existing stage

```bash
bun run gen:provider --stage tts --id mlx/kokoro-v2 --backend mlx --ram 1
```

Then fill in `run()`, and add the id to a profile's `route`. Until it is routed it is
registered but unreachable — which is correct, not a bug.

Measure `ramGB` rather than guessing; it is the Governor's only input.

## A new pipeline step

```bash
bun run gen:stage --kind music --upstream beats,tts
```

Define the IO schemas, write `plan()`, then give it at least one provider. Add it to a
profile's `route` or it never runs.

`--pure` makes a provider-less stage that supplies its own `run()`, like `compose`.

## A new output shape

Drop a YAML file in `formats/`. Nothing to register.

## A new renderer

A render provider consuming the `Timeline` IR. It gets canvas, segments, shots with Ken
Burns rects, word-level caption cues, audio tracks and an asset map, and knows nothing
about any other renderer.

This was validated once: moving from Remotion to HyperFrames cost one provider file plus
the compositions (ADR 0012). **If a renderer swap needs more than that, the seam has
leaked** — that is the standing test of the Timeline IR.

A policy provider that dispatches between renderers resolves them by id through
`ctx.providersFor()`, never by import.

---

## Before you add a seam

ADR 0011: a seam — interface plus registry plus config routing — exists where **two real
implementations exist today**. One implementation gets a function.

`plugins/`, npm plugin loading and the `compose` `contribute()` hook were all dropped for
having exactly one consumer. `Provider.weights()` was added because kokoro, whisper and
flux all needed it — three callers, not a guess about a fourth.

---

## Things that are deliberately absent

Check `06-build-order.md`'s deferred table before adding one back; each entry has a
reason, and the ADR process exists for disagreeing with it.

Most likely to be re-proposed, per `CLAUDE.md`: an agentic orchestration framework
(ADR 0013) and local generative video (ADR 0014). Both were argued through. If you
disagree, write a superseding ADR — do not edit the old one and do not quietly implement
the opposite.

---

## Claiming a name

Before defining any schema, table, IR type or stage IO shape, check `docs/SCHEMAS.md` and
add your row. It records names and owners, never fields — a second copy of a shape is the
drift ADR 0008 exists to prevent.
