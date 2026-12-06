# 0005 Timeline IR is the renderer seam
Status: accepted
Decision: `compose` is a pure stage that emits a renderer-agnostic `Timeline` JSON (canvas, segments, shots, Ken Burns rects, word-level caption cues, audio tracks, asset map). Render providers consume only that.
Why: It is the only thing that makes the renderer swappable by config rather than by refactor, and it lets ffmpeg, a browser renderer and an audio-only cut coexist without knowing about each other.
Consequence: Policy providers such as `hybrid` dispatch to sibling renderers by id through `ctx.providersFor()`, never by import, because the boundary rules forbid sibling imports. Validated once by ADR 0012: that swap cost one provider file.
