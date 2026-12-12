import type { TimelineV2 } from "@core/timeline.ts";
import type { CaptionTrack, Element } from "@core/timeline-elements.ts";
import { landed, scaleFor, zoomView, type Point } from "@shared/demo-zoom.ts";
import { wordStart, type TimedWord } from "@shared/sync-points.ts";

/**
 * The fold for a product demo (plan 07 §4.2): narration over screenshots, one shot a
 * step, each step a click on a point of its screen.
 *
 * Every time here is a word's: a step's click is the start of the narration word its
 * `cue` names (`wordStart`), and the zoom, the cursor and the callout are placed
 * around that instant — the zoom has reached its hold before the click, the cursor
 * arrives on it, the callout appears with it. The cursor and the callout are drawn
 * where the clicked point is AFTER the zoom (`landed`), so they stay on it.
 *
 * A model never gives a coordinate here: points come from `capture`'s events file
 * or from `locate`, and code computes the rest.
 */
interface DemoStep {
  /** The screenshot's asset id. */
  readonly screen: string;
  /** Where the click is, as a fraction of the screenshot. */
  readonly point: Point;
  /** The narration word (or words) the click lands on. */
  readonly cue: string;
  /** Callout text; none, no callout. */
  readonly label?: string;
}

export interface DemoInput {
  readonly canvas: { width: number; height: number; fps: number };
  readonly narration: { readonly assetId: string; readonly durationMs: number };
  /** Film time. */
  readonly words: ReadonlyArray<TimedWord>;
  readonly steps: ReadonlyArray<DemoStep>;
  readonly assets: Readonly<Record<string, string>>;
  /** Zoom at the hold, raised per step as far as centring needs (`scaleFor`); demo.md: isolate at 1.6–2x. */
  readonly scale?: number;
}

/** A step's shot starts this long before its click: establish, then the 0.5 s push, then hold. */
const LEAD_MS = 1400;
const PUSH_MS = 500;
const TAIL_MS = 1500;
const FULL = { x: 0, y: 0, w: 1, h: 1 };
const CURSOR_HOME: Point = { x: 0.62, y: 0.72 };

export function buildDemo(input: DemoInput): TimelineV2 {
  const scale = input.scale ?? 1.8;
  let from = 0;
  const clicks = input.steps.map((s, i) => {
    const at = wordStart(input.words, s.cue, from);
    if (at === undefined) throw new Error(`demo step ${i + 1}: no narration word says "${s.cue}" (after ${from} ms)`);
    from = at + 1;
    return at;
  });
  const starts = clicks.map((c, i) => (i === 0 ? 0 : Math.max(clicks[i - 1]! + 1, c - LEAD_MS)));
  const lastWord = input.words.at(-1)?.endMs ?? 0;
  const endMs = Math.max(input.narration.durationMs, lastWord, clicks.at(-1) ?? 0) + TAIL_MS;

  const shots = input.steps.map((s, i) => {
    const startMs = starts[i]!;
    const durationMs = (starts[i + 1] ?? endMs) - startMs;
    const click = clicks[i]! - startMs;
    const view = zoomView(s.point, scaleFor(s.point, scale));
    const prev = landed(input.steps[i - 1]?.point ?? CURSOR_HOME, view);
    const to = landed(s.point, view);
    const block = (id: string, blockId: string, z: number, at: number,
      params: Record<string, string | number | boolean>,
      sync: Record<string, number>, tracks: Record<string, string> = {}): Element => ({
      id: `${s.screen}-${id}`, kind: "block", blockId, params, sync, tracks,
      startMs: at, durationMs: durationMs - at, z, frame: { ...FULL }, motion: [],
    });
    const elements: Element[] = [
      block("zoom", "focus-zoom", 0, 0, { targetX: s.point.x, targetY: s.point.y, scale: view.scale },
        { zoom: Math.max(0, click - PUSH_MS - 500), back: Math.max(click + 600, durationMs - 700) }, { screen: s.screen }),
      block("cursor", "cursor", 5, 0, {
        fromX: clamp01(prev.x), fromY: clamp01(prev.y), toX: clamp01(to.x), toY: clamp01(to.y), size: 0.05,
      }, { click }),
    ];
    if (s.label !== undefined && click < durationMs) {
      elements.push(block("callout", "callout", 4, click, { x: clamp01(to.x), y: clamp01(to.y), label: s.label }, { in: 0 }));
    }
    return { id: `step-${String(i + 1).padStart(2, "0")}`, startMs, durationMs, elements,
      transitionIn: { kind: "cut" as const, durationMs: 80 } };
  });

  const captions: CaptionTrack = {
    cues: input.words.filter((w) => w.endMs > w.startMs).map((w) => ({ text: w.word, startMs: w.startMs, endMs: w.endMs })),
    style: "plain", groupWords: 4, placement: "bottom",
  };
  return {
    version: 2,
    canvas: input.canvas,
    assets: { ...input.assets },
    segments: [{ id: "body", kind: "body", startMs: 0, durationMs: endMs, shots, overlays: [], captions }],
    audio: [{
      id: "narration", assetId: input.narration.assetId, role: "narration", startMs: 0, gainDb: 0,
      inMs: 0, fadeInMs: 0, fadeOutMs: 0,
    }],
  };
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
