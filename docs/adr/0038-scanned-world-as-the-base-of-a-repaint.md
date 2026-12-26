# 0038 A scanned 3D world as data: the motion and layout under a repaint

Status: accepted (owner, 2026-12-26: realism is to come from a local video-to-video repaint, VACE with depth control, over the Blender render; Blender owes it silhouette, motion, camera and depth, not texture). Extends ADR 0033; `blender/subject-loop` is unchanged and nothing in the pipeline reads this kit yet.

Decision: a shot can be built wholly in 3D from `models/blender/world.yaml`. `sidecars/blender_world.py` renders it as colour and as depth, at the size and rate the repaint takes.

## What is data and what is code

- **Data:** subjects (file, scale, bone names), moods (sky photograph, sun, haze), settings (which scans stand where, a nest, scattered plants), shots (act, subject, setting, mood, lens, camera). A new one is an entry; `test/shared/blender-world-kit.test.ts` fails on a name that leads nowhere.
- **Code:** the acts, `perched`, `fall` and `soar` in `ACTS`. An act turns bones by their role, so another bird needs its bone names, not a new act.
- **Assets** are under `scans` in `assets.yaml`, with the same licence rule as the animals: CC0, or CC-BY with its credit line.

## The base

480x832 at 16 fps and 4n + 1 frames, which is what Wan 2.1 VACE is given in `vace-proof`. Depth is `near / z`: white at the shot's `near` metres, black at the sky. The nest, the ledge and the near cliff are in it; the ridges, 700 m and more away, come out within a level or two of black, like the sky, so the repaint is free to invent the distance.

## What was learnt on the way

- **The subject was the give-away, not the renderer.** A CC0 museum scan of a golden eagle with a head bone put into it looked far closer to a photograph than any rigged bird found. It cannot fly: it is one still pose. The flying bird is a rigged CC-BY model, and **it is a bald eagle**, so the two do not match in colour. Under a depth repaint the reference picture sets the plumage; without one this has to be solved.
- **Several well-liked "free" eagles on Objaverse are not free:** a game rip (named by its material), and one commercial model uploaded by three accounts. A licence field is the uploader's claim; look at the file and the uploader.
- **Cycles was not affordable.** One 480x854 still at 96 samples had not finished after 4 min 10 s, with another GPU job running, and was stopped. EEVEE made two in 15 s.

## Not decided here

How a film chooses a shot from the kit, and how the repaint is wired in. The plan was enums picked by qwen behind a profile option; it waits for the repaint's own result.
