import { TimelineV2 } from "@core/timeline.ts";

/**
 * A two-shot v2 film with something of every kind the browser draws: Ken Burns, a
 * solid on half the frame, a blurred-fit image with a tween, a transition into the
 * second shot, a title overlay across the seam, captions and a trimmed narration.
 */
export const full = { x: 0, y: 0, w: 1, h: 1 };
export const v2Film = (over: { transition?: string; style?: string; title?: string; overlays?: unknown[] } = {}) => TimelineV2.parse({
  version: 2,
  canvas: { width: 320, height: 180, fps: 30 },
  assets: { a: "a.png", b: "b.png", nar: "n.wav" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [
      { id: "a", startMs: 0, durationMs: 2000, elements: [
        { id: "a-img", kind: "image", assetId: "a", startMs: 0, durationMs: 2000, z: 0, frame: full,
          kenBurns: { from: full, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } } },
        { id: "half", kind: "solid", color: "#00ff00", startMs: 0, durationMs: 2000, z: 1, frame: { x: 0.5, y: 0, w: 0.5, h: 1 } },
      ] },
      { id: "b", startMs: 2000, durationMs: 2000,
        transitionIn: { kind: over.transition ?? "crossfade", durationMs: 400 },
        elements: [{ id: "b-img", kind: "image", assetId: "b", startMs: 0, durationMs: 2000, z: 0, frame: full, fit: "blur",
          motion: [{ property: "scale", from: 1, to: 1.1, startMs: 0, durationMs: 2000 }] }] },
    ],
    overlays: over.overlays ?? [{ id: "t", kind: "text", text: over.title ?? "Everest, 1924", role: "title", startMs: 1500, durationMs: 1000,
      z: 5, frame: { x: 0.1, y: 0.4, w: 0.8, h: 0.2 }, entrance: "blurIn", exit: "fade" }],
    captions: { cues: [{ text: "two", startMs: 300, endMs: 700 }, { text: "climbers", startMs: 700, endMs: 1200 }],
      style: over.style ?? "plain" },
  }],
  audio: [{ id: "nar", assetId: "nar", role: "narration", startMs: 300, gainDb: 0, outMs: 900 }],
});

