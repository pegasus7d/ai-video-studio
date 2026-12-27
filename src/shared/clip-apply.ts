import { ClipOp, SLOTS, type ClipOpInput } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { clipGain } from "@shared/audio-graph.ts";
import { lengthOf, MIN_MS, read, refuse, write, type Clip } from "@shared/clip-film.ts";
import { leadIn, ownEnds } from "@shared/clip-lead.ts";
import { keptPieces, PAUSE_FADE_MS, removalRanges } from "@shared/clip-words.ts";

/**
 * Clip ops applied to a footage film (plan 07 §4.4, S7). Pure: film in, film out.
 *
 * The base track is a sequence — clips end to end, as compose lays them — so every op
 * edits the sequence and the positions are recomputed after it (`clip-film.ts`): a trim
 * ripples, a delete closes up, and only a transition overlaps two clips. Overlays are anchored
 * to the clip they start over and move with it. A refusal is a `ClipRefusal` with a
 * stable code, thrown before any film is returned; compose replays only ops that were
 * accepted, so there it never fires.
 */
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
  const splice = (c: Clip, pieces: ReadonlyArray<readonly [number, number]>, joined: Clip["transitionIn"] = { kind: "cut", durationMs: 80 }): void => {
    if (pieces.length === 0) refuse("too-short", `that would leave nothing of ${c.id}`);
    const taken = ids();
    const made = pieces.map(([inMs, outMs], k) => {
      const id = k === 0 ? c.id : freshId(c.id, taken);
      taken.add(id);
      return { ...c, id, inMs, outMs, ...(k === 0 ? {} : { leadMs: 0, transitionIn: joined }), ...(k === pieces.length - 1 ? {} : { tailMs: 0 }) };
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
      case "music": break; // under the whole film, and laid there after the fold (`footage.ts`)
      case "lead": leadIn(clips, find(op.clip), op.ms, source); break;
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
        const r = removalRanges(words, op.remove, source(c.assetId)?.measured?.quiet);
        if (!r.ok) return refuse(r.code, r.message);
        const pieces = keptPieces(c.inMs, c.outMs, r.ranges, MIN_MS);
        if (pieces.length === 1 && pieces[0]![0] === c.inMs && pieces[0]![1] === c.outMs) refuse("no-such-words", `nothing to cut in ${c.id}.`);
        // A pause leaves its two sides fading into each other, or the picture jumps.
        splice(c, pieces, op.remove === "silences" ? { kind: "crossfade", durationMs: PAUSE_FADE_MS } : undefined);
        break;
      }
    }
  }
  ownEnds(clips);
  return write(t, clips, pinned);
}
