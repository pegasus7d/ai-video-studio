import type { TrackFrame } from "@shared/tracks.ts";

/**
 * What a director is told about a clip's hands (`read_tracks`): how much of it was
 * measured, when hands are in view, and the moments an arm reaches out — the cue a
 * reactive effect fires on (plan 07 §4.7). Plain geometry over the stored tracks.
 */
export interface HandSummary {
  /** Share of sampled frames with a hand found, 0–1. */
  readonly measured: number;
  readonly spans: ReadonlyArray<{ readonly fromMs: number; readonly toMs: number }>;
  readonly reaches: ReadonlyArray<{ readonly tMs: number; readonly side: "L" | "R" }>;
}

/** A gap of up to this many samples is a blink, not a hand leaving the frame. */
const BRIDGE = 2;
/** Wrist to its own shoulder, in shoulder widths, beyond which an arm is reaching. */
const REACH = 2;
const SHOULDER = { L: 11, R: 12 } as const;

export function handSummary(frames: ReadonlyArray<TrackFrame>, fps: number): HandSummary {
  const step = 1000 / fps;
  const seen = frames.filter((f) => f.status === "measured").map((f) => f.tMs);
  const spans: { fromMs: number; toMs: number }[] = [];
  for (const t of seen) {
    const last = spans.at(-1);
    if (last !== undefined && t - (last.toMs - step) <= BRIDGE * step) last.toMs = Math.round(t + step);
    else spans.push({ fromMs: t, toMs: Math.round(t + step) });
  }
  return {
    measured: frames.length === 0 ? 0 : seen.length / frames.length,
    spans,
    reaches: (["L", "R"] as const).flatMap((side) => reachesOf(frames, side)).sort((a, b) => a.tMs - b.tMs),
  };
}

/** The farthest frame of each run of frames where that side's arm is out. */
function reachesOf(frames: ReadonlyArray<TrackFrame>, side: "L" | "R"): { tMs: number; side: "L" | "R" }[] {
  const out: { tMs: number; side: "L" | "R" }[] = [];
  let best: { tMs: number; d: number } | undefined;
  for (const f of frames) {
    const d = extension(f, side);
    if (d > REACH) {
      if (best === undefined || d > best.d) best = { tMs: f.tMs, d };
    } else if (best !== undefined) {
      out.push({ tMs: best.tMs, side });
      best = undefined;
    }
  }
  if (best !== undefined) out.push({ tMs: best.tMs, side });
  return out;
}

function extension(f: TrackFrame, side: "L" | "R"): number {
  const wrist = f.hands.find((h) => h.side === side)?.points[0];
  const [l, r, s] = [f.pose?.[SHOULDER.L], f.pose?.[SHOULDER.R], f.pose?.[SHOULDER[side]]];
  if (wrist === undefined || l === undefined || r === undefined || s === undefined) return 0;
  const width = Math.hypot(l[0] - r[0], l[1] - r[1]);
  return width === 0 ? 0 : Math.hypot(wrist[0] - s[0], wrist[1] - s[1]) / width;
}
