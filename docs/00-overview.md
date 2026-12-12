# 00 — Overview

*Read this when you are new to the repo and want the product in two minutes.*

## What it makes

A 10–25 minute narrated story video from a topic string. Script, voice, images, motion,
captions and music are all generated locally. Output is a 1080p MP4. A second format
produces 30–60s vertical shorts from the same run.

Genres it targets: history explainers, mythology, true crime, documentary narration.

## What it deliberately does NOT do

**Cinematic generative video.** A 22B video model does not fit in 16 GB, and no
quantization, offloading, or language choice changes that arithmetic. See
`adr/0014-scope-no-generative-video.md`. What it does do, since ADR 0027, is
image-to-video on a beat's own still — a 5B model, a few seconds a shot, the
opening shot by default — never a film generated from text.

This is not a limitation we work around — it is a genre fit. Story channels are stills with
slow pans over narration. That *is* the convention. The viewer is not waiting for camera
movement; they are listening.

## Why the numbers work

| | 15-min story video | 15 min of local text-to-video |
|---|---|---|
| Unit | ~180 images @ ~5s each | ~450 clips @ 2s |
| Local cost | ~9s per image → **~27 min** | ~3.7 min per clip → **~28 hours** |
| Verdict | runs while you sleep | not possible |

## Where quality actually comes from

In rank order, and this ordering should drive where effort goes:

1. **The script.** A 15-minute video lives or dies on whether the writing holds attention.
2. **The voice.** Flat narration loses viewers faster than mediocre images.
3. **Pacing** — image changes landing on narration beats, not on a timer.
4. **The images.** Last. Consistent and competent beats striking and incoherent.

The pipeline exists to make 1–3 cheap to iterate on. That is what the stage-level re-run
loop is for: change one thing, re-render one stage, compare.

## The mental model

```
topic → script → beats → ┬→ tts → stt ─┐
                         └→ image ─────┼→ compose → render → out/<format>.mp4
                            (video)    │   (Timeline IR)
                            (music)  ──┘
```

Every arrow is an artifact on disk with a content hash. Nothing is held in memory between
stages. That is what makes a 40-minute render resumable after a crash, and what makes
"re-run only the images" cost image time and nothing else.

## Cost model

Zero marginal cost. The real costs are **render wall-clock** on a throttling fanless
machine, and **disk** (~30–60 GB of model weights).

If this ever needs to scale, the provider registry means swapping to paid APIs is a config
change, not a rewrite — see `04-config.md`, profile `quality-paid`.

## Known open risk

**YouTube's policy on mass-produced AI content.** Unresearched as of 2026-12-06. This is a
business risk, not an engineering one, but it can invalidate the product regardless of how
well the code works. Check before investing in channel growth.
