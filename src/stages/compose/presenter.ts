import type { Element } from "@core/timeline-elements.ts";
import type { ComposeInput } from "@stages/compose/build.ts";

/**
 * The talking presenter's overlays (ADR 0026): a still of the portrait under the whole
 * film, and above it each beat's `mlx/liveportrait` clip where that beat's narration
 * plays — silent, since the narration track already carries the voice. A cut beat has
 * no narration, so it has no clip; between beats the still holds, eyes open, mouth shut.
 *
 * The clip is square, so the frame is square in pixels: low right, beside the caption
 * column `caption-zone.ts` leaves (ids starting `narrator-` count as the narrator there).
 */
// ponytail: one placement per canvas shape; a `layout` per format when a film wants the presenter elsewhere.
export function presenterFrame(canvas: { width: number; height: number }): Element["frame"] {
  const { width: W, height: H } = canvas;
  const wide = W >= H;
  const w = wide ? 0.28 : 0.46;
  const h = Math.min(0.9, (w * W) / H);
  return { x: 0.98 - w, y: Math.min(wide ? 0.42 : 0.5, 1 - h), w, h };
}

export function presenterOverlays(input: ComposeInput, voiceAt: ReadonlyMap<string, number>, durationMs: number): Element[] {
  const frame = presenterFrame(input.canvas);
  const clips: Element[] = [];
  for (const beat of input.beats) {
    const at = voiceAt.get(`nar-${String(beat.index).padStart(4, "0")}`);
    if (at === undefined || beat.clipAsset === undefined || at >= durationMs) continue;
    clips.push({
      id: beat.clipAsset, kind: "video", assetId: beat.clipAsset, inMs: 0, rate: 1, fit: "cover", keepAudio: false,
      startMs: at, durationMs: Math.min(beat.audioDurationMs ?? 0, durationMs - at), z: 11, frame: { ...frame }, motion: [],
    });
  }
  const still: Element = {
    id: "narrator-still", kind: "image", assetId: "narrator-still", fit: "cover",
    startMs: 0, durationMs, z: 10, frame: { ...frame }, motion: [],
  };
  return [still, ...clips];
}
