# 00 — Overview

*Read this when you are new to the repo and want the product in two minutes.*

## What it makes

- **Narrated films** from a topic: script, voice, pictures, camera moves and music. 30 seconds to 25 minutes, 16:9 or 9:16.
- **Animated films** of a series: every shot painted whole, with its sound, by MiniMax H3, and characters who can talk to each other.
- **Films from supplied clips**: joined, trimmed, reordered, with music and captions when asked.

Output is an MP4. All of it is driven from one chat box, or from the `avs` command.

## Where it runs

Everything runs on the Mac except the animated shots. Those go to a Colab GPU, which costs compute units, because a model of
that size does not fit in 16 GB (ADR 0014, 0043). A narrated film is stills under a slow camera move, which is what story
channels look like, and costs nothing to make (ADR 0050).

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
topic → script → beats → ┬→ tts → stt ────────┐
                         ├→ image → (video) ──┼→ compose → render → <film>.mp4
                         ├→ (sfx) ────────────┤   (Timeline IR)
                         └→ (music) ──────────┘
clips → ingest → transcribe ──────────────────┘
```

Every arrow is an artifact on disk with a content hash. Nothing is held in memory between
stages. That is what makes a 40-minute render resumable after a crash, and what makes
"re-run only the images" cost image time and nothing else.

## Cost model

On the Mac the costs are render time, on a machine without a fan, and disk: 17.5 GB for the brain and about 7 GB for the
voices, Whisper and FLUX. On Colab a painted shot costs units; `08-running.md` has the figures.

## Known open risk

**YouTube's policy on mass-produced AI content.** Not researched. This is a
business risk, not an engineering one, but it can invalidate the product regardless of how
well the code works. Check before investing in channel growth.
