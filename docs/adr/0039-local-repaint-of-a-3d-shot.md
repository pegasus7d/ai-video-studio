# 0039 A 3D shot is painted over by a local video model

Status: accepted (owner, 2026-12-26). Extends ADR 0038, whose kit it films, and ADR 0037, whose budget it shares. Off by default.

Decision: for one or two shots a film, Blender makes the layout, the camera and the motion, and Wan2.1 VACE 1.3B paints a photograph over its depth pass, in the look of the shot's own still. `sdcpp/wan2.1-vace-1.3b-repaint`, a `video` provider, not a new stage: it takes a still and a prompt and gives a clip, as the other two do.

## The settings, and why

- **Depth is the control, never the colour render.** With colour, VACE hands the Blender picture back (`vace-proof`, arm ii). So Blender draws only depth.
- **Self-Forcing DMD LoRA, 4 steps, no CFG, 384x672 (672x384 lying).** 17 frames took 147 s against 981 s at 480x832, 8 steps and CFG 6, and the burnt colours went. 480x832 looks best and costs 2.3 times as much; at 320x560 the subject smears.
- **The tiny decoder, tiled in space and never in time.** Decoding 33 frames whole wants about 16 GB. It carries memory from frame to frame, so a tile in time starts cold: the first proof flashed darker at frames 12 and 24 of each window.
- **ffmpeg lanczos to the canvas.** An AI upscaler is a later change to one filter.

## Windows

A shot longer than 33 frames is painted in windows of 33. VACE can continue a clip: its mask says which frames to leave alone. `sd-cli -M vid_gen` cannot ask for that, as its mask is all ones, but the same binary runs DGL programs, so `sidecars/vace_window.dgl` is sd.cpp's own VACE program with that mask exposed. A later window gets the last painted frame as its first, masked as known, and the shared frame is shown once. One frame carries the look, not the speed of the motion; the depth carries that.

## Which shots

A kit shot with a `repaint:` block in `world.yaml` names the animal it stands for, the words that call for it, the still's prompt and the motion's. With `ollama/qwen-beats: { repaint: 1 | 2 }`, a line already cast with that animal (ADR 0033) that has one of the words becomes the shot; each kit shot is used once. Words and not a model's choice, because two shots are on offer; ADR 0038's enum is the step after.

The beat then has no `subject`: its still is a whole picture with the animal in it, because it is the reference. So every failure is a good still with a camera move, and Wan2.2 is told to leave it alone, which keeps ADR 0037's one clip a film.

The clip plays once and holds its last frame to the end of the shot. Repeating it, as compose does with the loops, would jump the bird back.

## Limits

- **Two shots, both of an eagle.** Other animals and acts need a kit shot of their own, painted and looked at closely before it gets a `repaint:` block.
- **The depth of a flying bird is marked.** A small bird is a flat silhouette whose fanned tail reads as a head, and the first `soar` flew backwards. So `blender_world.py` paints a rigged bird's head and neck white and fades its tail and legs into the sky (`Bird.mark`), and the shot's `motion` says which way it flies. It is no longer pure depth there; nothing else in the picture changes.
- **Faces are the weak part.** Depth says nothing about where a beak or an eye is, so a turning head goes soft.
- **The still does not know the shot's layout.** It is asked for in words and comes out close, not equal. Where they disagree the depth wins.
- **16 fps** in a 30 fps film.
- **Licences.** VACE is Apache-2.0. The LoRA's repo states no licence; what it was extracted from is Apache-2.0 (`sidecars/NOTICE.md`). A shot on a CC-BY scan prints its credit line in the run log: the flying eagle is one, the nest is CC0.
