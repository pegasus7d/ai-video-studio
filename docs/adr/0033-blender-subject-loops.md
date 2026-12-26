# 0033 The film's animal is one 3D model, looped by Blender over a picture of the place
Status: accepted (owner brief 2026-12-26, `~/Lab/refs/briefs/build-blender.md`; research `~/Lab/refs/research/blender.md`). Supersedes nothing: 0014 stands, and 0027-0031 still say how a still is animated.

Decision: A shot about an animal in `models/blender/assets.yaml` gets that model, moving. The image model draws the place alone, and `blender/subject-loop`, first in the `video` chain of `profiles/hybrid-3d.yaml`, lays a loop of the animal over it.
- **qwen casts, and never writes a scene** (0022's rule). After the picture prompts, `ollama/qwen-beats` with `subjects: true` asks the `caster` pack for a row a shot: `asset`, `action`, `camera`, `placement`, `travel` from lists, `scale` clamped to 0.2-0.8, and `setting`, the place with nobody in it. `asset` comes from the library or is `none`.
- **Code holds the promises a 7B does not keep.** A setting that names an animal, a part of one or a person is asked again once, then borrows its neighbour's. A place an earlier shot already has keeps its first clause and gets another light and framing from a short list (asked again, qwen gave the same words). A shot whose own picture shows the cast animal is cast whatever the row said. Two assets sharing a tag become the one used most. In a film about animals and no people, a shot left uncast gets its place alone, unless it shows an animal the library lacks.
- **Blender renders the animal alone, in a square, on a transparent film; ffmpeg does the rest**: size, place, facing, travel, a slow bob. So the cache key is the asset's bytes, clip, camera, light, size, frames, the script's bytes and which Blender. Placement, scale and travel are not in it, and one loop serves every shot and film that asks for it.
- **Light is one of nine names** (day/dusk/night x warm/neutral/cool) read from the plate, not a match per plate: close enough to sit in the picture, few enough that loops are still shared.
- **Staying put loops whole cycles; travelling is one clip as long as the shot**, because a repeat would jump the animal back to where it started.
- **A cast shot always gets its clip**, whatever the `animate` level: without it the picture is an empty place. A supplied photograph never gets one.
- **Blender is a separate program.** The app runs as a subprocess on one GPL-3.0-or-later script (`sidecars/blender_scene.py`) that imports nothing from the studio. Its output is ours.

Why:
- run_mxm1tbi5 drew its eagle chick as a chick, an eagle, a dove and a man with wings. FLUX cannot be asked for the same animal twice; a mesh cannot be anything else.
- Untuned 7B models fail to write a runnable Blender script a third of the time or more (research Q1). Enums cannot fail that way.
- Rendering is cheap here: see `subject3d` in docs/experiments.md, against ~70 s for each FLUX still and 442 s for a Wan clip.
- EEVEE draws `is_shadow_catcher` as an opaque white plane (measured, 5.2.6), so the ground is a material that shows only its shadow.
- Rejected: a `render` provider (it would have to redo captions, and Blender cannot shape Devanagari); full 3D scenes (spatial layout is qwen's weak spot); `pip install bpy` (a second Python, and GPL code in our process); FLUX with a reference picture (untried: it may fix drift, but nothing moves).

Consequence:
- The look is stylised: a low-poly animal over a photographic place. Whether to ship it is the owner's call; `hybrid-fast` is unchanged.
- The library holds adult animals. An eagle chick is played by the eagle, and nothing perches: the pack's eagle has a flying clip and a drooped pose. A perched or nested bird needs another asset.
- An animal on the ground is put at one height in the frame; nothing reads where the plate's ground is.
- When Blender fails on a cast shot, Wan passes on it too (an empty place is not worth ~7 min) and the shot ships as its place.
- Assets are downloads, not committed. Only CC0, CC-BY with its credit line, MIT, Apache-2.0 and our own parse.
- `Backend` gains `blender`. `VideoIn` and a beat gain an optional `subject`; a film without one hashes as it did.
