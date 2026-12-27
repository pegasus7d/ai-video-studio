# 0046 RelayVSR makes the clip larger; H3 draws it again only on a big GPU

Status: accepted (owner, 2026-12-27). Changes the upscale of ADR 0042; the `finish` stage and its rules stay.

Decision: the finish stage's upscale is Comfy-Org's own RelayVSR x2 workflow. MiniMax H3's re-draw is the high-quality option, and both, with the film look, are their authors' workflows, not ours.

- **The re-draw does not fit a T4.** Its author draws at a short side of 1536 and reports about 50 GB of card memory. On a T4 we estimate 2.7 hours for a six-second clip (not measured).
- **RelayVSR needs less**: 5.3 GB of weights, one step, no prompt and no pictures. It keeps every frame, the frame rate and the sound. We have not run it yet, so its look and time are open.
- **We copy the workflow, we do not write it again.** Our own version of the re-draw told H3 the output's size where the author gives the clip's, had no tiles, and used a later node version that refused it. The copies change only their slots, and leave out the realism LoRA (ADR 0042). `workflows/comfy/LICENSES.md` says what was changed and holds the MIT notices.
- **The node version belongs to the workflow**: `install.sh` pins the one the author tested.
- `megapixels` is gone: each workflow sets its own size.
