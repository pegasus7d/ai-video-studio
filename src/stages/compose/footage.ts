import type { Measured, TimelineV2, Word } from "@core/timeline.ts";
import { clipGain } from "@shared/audio-graph.ts";
import { applyClipOps } from "@shared/clip-apply.ts";
import type { ClipOp } from "@core/clip-ops.ts";

/**
 * The fold for a footage project (plan 07 §4.4, ADR 0023): clips and no narration.
 *
 * The clips go end to end on the base track, in the order they were ingested, each a
 * full-frame video keeping its own sound as a linked source track at one loudness (`clipGain`), fitted `blur` — whole,
 * over a blurred fill of itself, as the explainer's stills are — so a 16:9 clip on a
 * 9:16 short has no black bars. Nothing is
 * transcoded and nothing is cut: this is the film before anyone has edited it, and
 * the clip verbs (S7) edit from here.
 */
export interface FootageInput {
  readonly canvas: { width: number; height: number; fps: number };
  readonly clips: ReadonlyArray<{ assetId: string; name?: string | undefined; durationMs: number; hasAudio: boolean; words?: ReadonlyArray<Word> | undefined; measured?: Measured | undefined }>;
  readonly assets: Readonly<Record<string, string>>;
  /** The clip edits made since (S7), replayed in order on the film as ingested. */
  readonly clipOps?: ReadonlyArray<ClipOp> | undefined;
}

const FULL = { x: 0, y: 0, w: 1, h: 1 };

export function buildFootage(input: FootageInput): TimelineV2 {
  const raw = laidOut(input);
  return input.clipOps === undefined || input.clipOps.length === 0 ? raw : applyClipOps(raw, input.clipOps);
}

function laidOut(input: FootageInput): TimelineV2 {
  let cursor = 0;
  const shots = input.clips.map((c) => {
    const startMs = cursor;
    cursor += c.durationMs;
    return {
      id: c.assetId, startMs, durationMs: c.durationMs,
      elements: [{
        id: `${c.assetId}-v`, kind: "video" as const, assetId: c.assetId, inMs: 0, rate: 1, fit: "blur" as const,
        keepAudio: c.hasAudio, startMs: 0, durationMs: c.durationMs, z: 0, frame: { ...FULL }, motion: [],
      }],
      transitionIn: { kind: "cut" as const, durationMs: 80 },
    };
  });
  return {
    version: 2,
    canvas: input.canvas,
    assets: { ...input.assets },
    segments: [{
      id: "body", kind: "body", startMs: 0, durationMs: cursor, shots, overlays: [],
      captions: { cues: [], style: "plain", groupWords: 4, placement: "bottom" },
    }],
    audio: shots.flatMap((s, i) => s.elements.filter((e) => e.keepAudio).map((e) => ({
      id: `${e.id}-audio`, assetId: e.assetId, role: "source" as const, linkId: e.id,
      startMs: s.startMs, gainDb: clipGain(input.clips[i]!.measured?.lufs), inMs: 0, outMs: e.durationMs, fadeInMs: 0, fadeOutMs: 0,
    }))),
    sources: Object.fromEntries(input.clips.map((c) => [c.assetId, {
      durationMs: c.durationMs, hasAudio: c.hasAudio, ...(c.name === undefined ? {} : { name: c.name }), ...(c.words === undefined ? {} : { words: [...c.words] }), ...(c.measured === undefined ? {} : { measured: c.measured }),
    }])),
  };
}
