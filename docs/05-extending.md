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

## A new 3D animal

An entry in `models/blender/assets.yaml` and its `.fbx` or `.glb` beside it (ADR 0033). No
code: qwen is offered it on the next run. Check three things by eye on one render: it faces
right (`yaw`), it has its colours (`colours`), and the clip's last frame is its first
(`loopable`). An action name that is not in the file fails with the names that are.

## A new 3D place, light or shot

An entry in `models/blender/world.yaml`, and one under `scans` in `assets.yaml` for each new file (ADR 0038).
`bun run scripts/fetch-polyhaven.ts` downloads Poly Haven ones. Look at it with
`scripts/experiments/real-world/run.py look <shot> --only 0,20`. Only a new act is code (`ACTS` in
`sidecars/blender_world.py`). Nothing in the pipeline reads this kit yet.

## A new animated series

A folder `series/<id>/` with `series.yaml` and its pictures, as `series/juno-and-pim/`: the style, each character's
look, each place, and what to ignore in each picture. Name it in a profile, `ollama/h3-shots: { series: <id> }`.
At most two characters are in a shot.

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

## A provider that chooses between providers

`hybrid/photo-or-generate` is the worked example: it decides per unit and delegates,
resolving siblings through `ctx.providersFor()` and never importing one (ADR 0005).

Two rules it has to respect, and so does yours:

- Partition the batch ONCE and run each group as a single batch. Alternating providers
  unit by unit would swap models per unit, which ADR 0004 forbids on a 16 GB machine.
- Pass the sub-provider its own params. `hybrid` hands `local/folder` an explicit
  `assign` map so the router's decision survives, rather than being re-derived.

Watch the path conventions at that seam. `hybrid` built absolute paths while
`local/folder` matched bare filenames; each was correct alone, and joining them produced
`.../images/Users/.../images/punisher.jpg`. The standalone tests of both passed.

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
(ADR 0013) and local generative video (ADR 0014; superseded only for a talking head by
0026 and for image-to-video on a beat's still by 0027). Both were argued through. If you
disagree, write a superseding ADR — do not edit the old one and do not quietly implement
the opposite.

---

## Claiming a name

Before defining any schema, table, IR type or stage IO shape, check `docs/SCHEMAS.md` and
add your row. It records names and owners, never fields — a second copy of a shape is the
drift ADR 0008 exists to prevent.

## Add an agent

`bun run gen:agent --id <name> --role director [--tools read_timeline,propose_edit]`

It writes `agents/<name>/AGENT.md` and nothing else — `git status` afterwards shows one
new directory and no change under `src/`. Edit the TODOs, name it in a profile's
`director:` line (`director: editor`, or `director: { pack: editor, model: <id> }` to
pick the model in the profile rather than in the hashed pack), and `bun run
agents:check`. A pack may list `scopes: { <scope>: [file.md] }` in its front matter:
`loadPack(root, id, scope)` adds those `references/` only for that scope, so a turn
does not carry instructions it will not use. A director is discovered at run time, the
way `profiles/` are; there is no registry to remember.

A **stage** agent is different and is bound to its provider by nature: the provider
composes that pack because the provider IS that agent. Its pack hash reaches
`artifactId`, so editing its instruction invalidates what the old wording produced.

## Add a tool

One file in `src/tools/`, then `bun run gen:tools`. The barrel is generated and
`tools:check` fails if it is stale, because a tool on disk but not in the barrel is a
verb a director reads about in its pack and cannot call. Input must be `strictObject`:
`z.object` strips unknown keys, so a model's misspelled argument would vanish and the
tool would run on defaults.
