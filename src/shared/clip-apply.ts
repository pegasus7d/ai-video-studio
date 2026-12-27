import { ClipOp, SLOTS, type ClipOpInput } from "@core/clip-ops.ts";
import { TimelineV2 } from "@core/timeline.ts";
import type { Element, Transition } from "@core/timeline-elements.ts";
import { clipGain } from "@shared/audio-graph.ts";
import { keptPieces, removalRanges } from "@shared/clip-words.ts";

/**
 * Clip ops applied to a footage film (plan 07 §4.4, S7). Pure: film in, film out.
 *
 * The base track is a sequence — clips end to end, as compose lays them — so every op
 * edits the sequence and the positions are recomputed after it: a trim ripples, a
 * delete closes up, and nothing on the base track can overlap. Overlays are anchored
 * to the clip they start over and move with it. A refusal is a `ClipRefusal` with a
 * stable code, thrown before any film is returned; compose replays only ops that were
 * accepted, so there it never fires.
 */
export type ClipRefusalCode = "no-such-clip" | "overrun" | "too-short" | "overlap" | "inside-word"
  | "no-such-words" | "no-transcript" | "no-sound" | "would-empty-video" | "not-footage" | "collateral" | "invalid";

export class ClipRefusal extends Error {
  constructor(readonly code: ClipRefusalCode, message: string) { super(message); }
}

interface Clip {
  id: string; assetId: string; inMs: number; outMs: number; rate: number;
  keepAudio: boolean; gainDb: number; fit: "cover" | "contain" | "blur"; transitionIn: Transition;
}
interface Pinned { element: Element; anchor: string; offsetMs: number }

/** Shorter than this is a flash, not a clip. */
const MIN_MS = 100;
const lengthOf = (c: Clip): number => Math.round((c.outMs - c.inMs) / c.rate);
const refuse = (code: ClipRefusalCode, message: string): never => { throw new ClipRefusal(code, message); };

function read(t: TimelineV2): { clips: Clip[]; pinned: Pinned[] } {
  const seg = t.segments[0];
  if (t.segments.length !== 1 || seg === undefined) return refuse("not-footage", "a footage film is one segment of clips");
  const clips = seg.shots.map((s): Clip => {
    const v = s.elements[0];
    if (s.elements.length !== 1 || v?.kind !== "video") return refuse("not-footage", `${s.id} is not a clip; clip ops edit footage films`);
    const sound = t.audio.find((a) => a.linkId === v.id);
    return { id: s.id, assetId: v.assetId, inMs: v.inMs, outMs: v.inMs + Math.round(v.durationMs * v.rate), rate: v.rate,
      keepAudio: v.keepAudio, gainDb: sound?.gainDb ?? 0, fit: v.fit, transitionIn: s.transitionIn };
  });
  const pinned = seg.overlays.map((element) => {
    const host = seg.shots.find((s) => element.startMs >= s.startMs && element.startMs < s.startMs + s.durationMs) ?? seg.shots[0]!;
    return { element, anchor: host.id, offsetMs: element.startMs - host.startMs };
  });
  return { clips, pinned };
}

function write(t: TimelineV2, clips: ReadonlyArray<Clip>, pinned: ReadonlyArray<Pinned>): TimelineV2 {
  const seg = t.segments[0]!;
  let cursor = 0;
  const at = new Map<string, { startMs: number; durationMs: number }>();
  const shots = clips.map((c) => {
    const place = { startMs: cursor, durationMs: lengthOf(c) };
    at.set(c.id, place);
    cursor += place.durationMs;
    return { id: c.id, ...place, transitionIn: c.transitionIn, elements: [{
      id: `${c.id}-v`, kind: "video" as const, assetId: c.assetId, inMs: c.inMs, rate: c.rate, fit: c.fit,
      keepAudio: c.keepAudio, startMs: 0, durationMs: place.durationMs, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [],
    }] };
  });
  const overlays = pinned.flatMap((p) => {
    const host = at.get(p.anchor);
    if (host === undefined) return [];
    // An overlay outlives a clip trimmed under it only up to the clip's end.
    const durationMs = Math.min(p.element.durationMs, host.durationMs - p.offsetMs);
    return durationMs <= 0 ? [] : [{ ...p.element, startMs: host.startMs + p.offsetMs, durationMs }];
  });
  const sound = shots.flatMap((s, i) => {
    const c = clips[i]!;
    return c.keepAudio ? [{ id: `${c.id}-v-audio`, assetId: c.assetId, role: "source" as const, linkId: `${c.id}-v`,
      startMs: s.startMs, gainDb: c.gainDb, inMs: c.inMs, outMs: c.inMs + s.durationMs, fadeInMs: 0, fadeOutMs: 0 }] : [];
  });
  const draft = {
    ...t,
    segments: [{ ...seg, durationMs: Math.max(1, cursor), shots, overlays }],
    audio: [...t.audio.filter((a) => a.role !== "source"), ...sound],
  };
  const parsed = TimelineV2.safeParse(draft);
  return parsed.success ? parsed.data : refuse("invalid", parsed.error.issues[0]?.message ?? "the edited film does not parse");
}

/** `clip-0001` -> `clip-0001.1`, the first suffix nobody has. */
function freshId(base: string, taken: ReadonlySet<string>): string {
  const root = base.split(".")[0]!;
  for (let k = 1; ; k++) if (!taken.has(`${root}.${k}`)) return `${root}.${k}`;
}

export function applyClipOps(t: TimelineV2, ops: ReadonlyArray<ClipOpInput>): TimelineV2 {
  let { clips, pinned } = read(t);
  const ids = () => new Set([...clips.map((c) => c.id), ...pinned.map((p) => p.element.id)]);
  const find = (id: string): Clip => clips.find((c) => c.id === id)
    ?? refuse("no-such-clip", `There is no clip ${id} in this film (it has ${clips.map((c) => c.id).join(", ")}).`);
  const source = (assetId: string) => t.sources?.[assetId];
  const splice = (c: Clip, pieces: ReadonlyArray<readonly [number, number]>): void => {
    if (pieces.length === 0) refuse("too-short", `that would leave nothing of ${c.id}`);
    const taken = ids();
    const made = pieces.map(([inMs, outMs], k) => {
      const id = k === 0 ? c.id : freshId(c.id, taken);
      taken.add(id);
      return { ...c, id, inMs, outMs, ...(k === 0 ? {} : { transitionIn: { kind: "cut" as const, durationMs: 80 } }) };
    });
    clips = clips.flatMap((x) => (x === c ? made : [x]));
  };

  for (const op of ops.map((o) => ClipOp.parse(o))) {
    switch (op.op) {
      case "trim": {
        const c = find(op.clip);
        const len = source(c.assetId)?.durationMs ?? Infinity;
        if (op.toMs > len) refuse("overrun", `${c.id}'s source is ${len} ms long; it cannot run to ${op.toMs} ms.`);
        const [inMs, outMs] = op.edge === "start" ? [op.toMs, c.outMs] : [c.inMs, op.toMs];
        if (outMs - inMs < MIN_MS) refuse("too-short", `${c.id} would play ${inMs}–${outMs} ms of its source, which is nothing.`);
        Object.assign(c, { inMs, outMs });
        break;
      }
      case "split": {
        const c = find(op.clip);
        const at = c.inMs + Math.round(op.atMs * c.rate);
        if (op.atMs < MIN_MS || at > c.outMs - MIN_MS) refuse("too-short", `${c.id} is ${lengthOf(c)} ms long; ${op.atMs} ms is not inside it.`);
        splice(c, [[c.inMs, at], [at, c.outMs]]);
        break;
      }
      case "move": {
        const c = find(op.clip);
        if (op.after === c.id) break;
        const rest = clips.filter((x) => x !== c);
        const i = op.after === "start" ? 0 : rest.indexOf(find(op.after)) + 1;
        // A transition is the join's, not the clip's: it stays where it was, or the first clip would take it to nothing.
        const joins = clips.map((x) => x.transitionIn);
        clips = [...rest.slice(0, i), c, ...rest.slice(i)].map((x, k) => ({ ...x, transitionIn: joins[k]! }));
        break;
      }
      case "delete": {
        if (pinned.some((p) => p.element.id === op.clip)) { pinned = pinned.filter((p) => p.element.id !== op.clip); break; }
        const c = find(op.clip);
        if (clips.length === 1) refuse("would-empty-video", "That is the only clip left; deleting it would leave no video.");
        clips = clips.filter((x) => x !== c);
        pinned = pinned.filter((p) => p.anchor !== c.id);
        break;
      }
      case "speed": find(op.clip).rate = op.rate; if (op.rate !== 1) find(op.clip).keepAudio = false; break;
      case "audio": {
        const c = find(op.clip);
        if (op.keep && source(c.assetId)?.hasAudio === false) refuse("no-sound", `${c.id} was recorded without sound.`);
        if (op.keep && c.rate !== 1) refuse("no-sound", `${c.id} plays at ${c.rate}x, and its sound can only play at 1x.`);
        Object.assign(c, { keepAudio: op.keep, ...(op.gainDb === undefined ? {} : { gainDb: clipGain(source(c.assetId)?.measured?.lufs) + op.gainDb }) });
        break;
      }
      case "transition": {
        const c = find(op.into);
        const prev = clips[clips.indexOf(c) - 1];
        if (prev === undefined) refuse("no-such-clip", `${c.id} is the first clip; there is nothing to transition from.`);
        else if (op.kind !== "cut" && op.ms > lengthOf(prev) / 2) refuse("overlap", `a ${op.ms} ms ${op.kind} would eat more than half of ${prev.id}.`);
        c.transitionIn = { kind: op.kind, durationMs: op.ms };
        break;
      }
      case "place": {
        const host = find(op.over);
        const src = source(op.asset) ?? refuse("no-such-clip", `There is no source ${op.asset} to place.`);
        const durationMs = op.seconds === undefined ? Math.min(lengthOf(host) - op.fromMs, src.durationMs) : Math.round(op.seconds * 1000);
        if (op.fromMs + durationMs > lengthOf(host)) refuse("overlap", `${host.id} is ${lengthOf(host)} ms; an overlay of ${durationMs} ms from ${op.fromMs} ms runs past it.`);
        if (durationMs > src.durationMs) refuse("overrun", `${op.asset} is only ${src.durationMs} ms long.`);
        const taken = ids();
        let n = 1;
        while (taken.has(`pip-${n}`)) n++;
        pinned = [...pinned, { anchor: host.id, offsetMs: op.fromMs, element: {
          id: `pip-${n}`, kind: "video", assetId: op.asset, inMs: 0, rate: 1, fit: "cover", keepAudio: false,
          startMs: 0, durationMs, z: Math.min(99, 10 + n), frame: { ...SLOTS[op.slot] }, motion: [],
        } }];
        break;
      }
      case "effect": {
        // Changes no clip; compose draws it after the fold (`withEffects`), so only its window is checked here.
        const host = find(op.clip);
        if (op.fromMs + op.seconds * 1000 > lengthOf(host)) refuse("overrun", `${host.id} is ${lengthOf(host)} ms; ${op.block} from ${op.fromMs} ms for ${op.seconds} s runs past it.`);
        break;
      }
      case "cut_words": {
        const c = find(op.clip);
        const words = source(c.assetId)?.words ?? refuse("no-transcript", `${c.id} has no transcript; was its sound transcribed?`);
        const r = removalRanges(words, op.remove);
        if (!r.ok) return refuse(r.code, r.message);
        const pieces = keptPieces(c.inMs, c.outMs, r.ranges, MIN_MS);
        if (pieces.length === 1 && pieces[0]![0] === c.inMs && pieces[0]![1] === c.outMs) refuse("no-such-words", `nothing to cut in ${c.id}.`);
        splice(c, pieces);
        break;
      }
    }
  }
  return write(t, clips, pinned);
}
