import { TITLE_AS, type NarratedOp as EditOp } from "@core/edits.ts";
import { badParam, fitsCanvas, loadBlocks, tracksNeeded, type Block } from "@core/block.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { ClipOp, ClipOpInput } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { applyClipOps } from "@shared/clip-apply.ts";
import { ClipRefusal, type ClipRefusalCode } from "@shared/clip-film.ts";
import { collateral, mentionedClips, targetsOf } from "@shared/preserve-set.ts";

/**
 * Can this edit be applied? Answered before it is staged.
 *
 * The retime-shorter-than-narration rule lived only in the compose fold, so a bad
 * edit was parsed, shown as a staged card, submitted, spawned as a child process and
 * only THEN threw — after the person had been told it worked. A refusal belongs
 * where the decision is made.
 *
 * A refusal is a value with a stable code, not an exception. A UI branches on a code
 * and cannot branch on a sentence, and the sentence will be rewritten.
 */
export interface OpRefusal {
  /** Stable, kebab-case. Safe to branch on. */
  readonly code: "shorter-than-narration" | "no-such-shot" | "would-empty-video"
    | "no-such-block" | "unknown-param" | "param-out-of-range" | "duration-out-of-range" | "past-the-end" | "does-not-fit-canvas" | "no-track";
  /** For a person. Carries the numbers, because they have to decide what to do next. */
  readonly message: string;
}

/** `shot-0099` -> 100, the number the person sees. */
const human = (id: string): string => {
  const m = /^shot-(\d+)$/u.exec(id);
  return m === null ? id : String(Number(m[1]) + 1);
};

/** What a block op is checked against besides the shots. Blocks default to `compositions/blocks/`. */
export interface FilmFacts {
  /** Absent: the canvas fit is not checked here, and compose's own parse is the last word. */
  readonly canvas?: { readonly width: number; readonly height: number };
  readonly blocks?: ReadonlyMap<string, Block>;
  /** Per source clip (`clip-0000`), the analyses with a resolved artifact. Absent: none are, and every `effect` that follows something is refused. */
  readonly tracks?: ReadonlyMap<string, ReadonlySet<"landmarks" | "matte">>;
}

export function checkOp(op: EditOp, shots: ReadonlyArray<ShotFacts>, film: FilmFacts = {}): OpRefusal | undefined {
  if (op.op === "captions") return undefined;
  if (op.op === "overlay") {
    const endS = Math.max(0, ...shots.map((s) => s.startMs + s.durationMs)) / 1000;
    if (op.at + op.seconds > endS) {
      return { code: "past-the-end", message: `The film is ${endS.toFixed(1)}s long; ${op.block} at ${op.at}s for ${op.seconds}s runs past it.` };
    }
    const follows = (film.blocks ?? loadBlocks()).get(op.block);
    if (follows !== undefined && tracksNeeded(follows.manifest).length > 0) {
      return { code: "no-track", message: `${op.block} follows a person in a clip; place it with effect on a clip, not as an overlay.` };
    }
    return checkBlock(op.block, op.params, op.seconds, film, false);
  }
  const shot = shots.find((s) => s.id === op.shot);
  if (shot === undefined) {
    // The fold drops these quietly, which is right for a STALE edit replayed against
    // a renumbered timeline — but wrong for one being staged now against a timeline
    // we are looking at.
    return {
      code: "no-such-shot",
      message: `There is no shot ${human(op.shot)} in this video (it has ${shots.length}).`,
    };
  }

  if (op.op === "retime") {
    // The narration is the floor: AudioTrack has no out-point, so a shorter shot
    // would play speech past its own picture.
    const narrationS = shot.durationMs / 1000;
    if (op.seconds < narrationS) {
      return {
        code: "shorter-than-narration",
        message:
          `Shot ${human(op.shot)} narrates for ${narrationS.toFixed(1)}s, so it cannot ` +
          `run ${op.seconds}s — speech cannot be trimmed. Cut the shot instead, or ` +
          `give it ${narrationS.toFixed(1)}s or more.`,
      };
    }
  }

  if (op.op === "title") {
    return checkBlock(op.as, { [TITLE_AS[op.as]]: op.text }, shot.durationMs / 1000, film, true);
  }

  if (op.op === "cut" && shots.length <= 1) {
    return {
      code: "would-empty-video",
      message: "That is the only shot left; cutting it would leave no video.",
    };
  }

  return undefined;
}

/**
 * Clip ops (S7): applied to the film they were read against, then the preserve-set
 * gate. All or none — the first refusal answers for the batch.
 */
export type ClipCheck =
  | { readonly ok: true; readonly timeline: TimelineV2 }
  | { readonly ok: false; readonly refusal: { readonly code: ClipRefusalCode; readonly message: string } };

export function checkClipOps(film: TimelineV2, ops: ReadonlyArray<ClipOpInput>, instruction = ""): ClipCheck {
  try {
    const after = applyClipOps(film, ops);
    const named = mentionedClips(instruction, film);
    const scope = named.size > 0 ? named : targetsOf(ops);
    const stray = collateral(film, after, scope);
    if (stray.length > 0) {
      return { ok: false, refusal: { code: "collateral",
        message: `That also changes ${stray.join(", ")}, which the instruction did not name (it names ${[...scope].join(", ")}).` } };
    }
    return { ok: true, timeline: after };
  } catch (err) {
    if (err instanceof ClipRefusal) return { ok: false, refusal: { code: err.code, message: err.message } };
    throw err;
  }
}

/**
 * A block, its values and its length, against its manifest. A title lasts its shot but
 * no longer than the block may (compose clips it the same way), so only a shot too
 * SHORT for the block refuses it.
 */
function checkBlock(id: string, params: Readonly<Record<string, unknown>>, seconds: number,
  film: FilmFacts, clipToMax: boolean): OpRefusal | undefined {
  const blocks = film.blocks ?? loadBlocks();
  const block = blocks.get(id);
  if (block === undefined) {
    return { code: "no-such-block", message: `There is no block "${id}". There are: ${[...blocks.keys()].join(", ")}.` };
  }
  const m = block.manifest;
  for (const [name, value] of Object.entries(params)) {
    const spec = m.variables[name];
    if (spec === undefined) {
      return { code: "unknown-param", message: `${id} has no "${name}"; it takes ${Object.keys(m.variables).join(", ")}.` };
    }
    const why = badParam(spec, value);
    if (why !== undefined) return { code: "param-out-of-range", message: `${id}'s ${name} must be ${why}; got ${JSON.stringify(value)}.` };
  }
  const s = clipToMax ? Math.min(seconds, m.duration.max) : seconds;
  if (s < m.duration.min || s > m.duration.max) {
    return { code: "duration-out-of-range", message: `${id} runs ${m.duration.min}–${m.duration.max}s; ${seconds.toFixed(1)}s is outside that.` };
  }
  if (film.canvas !== undefined && !fitsCanvas(m, film.canvas)) {
    return { code: "does-not-fit-canvas", message: `${id} is drawn for ${String(m.canvas)}, not a ${film.canvas.width}×${film.canvas.height} film.` };
  }
  return undefined;
}

/**
 * What `effect` needs beyond `checkClipOps` (which checks its clip and window): its
 * block and values, and every track the block follows resolved on the clip's SOURCE —
 * a split `clip-0001.1` follows `clip-0001`'s tracks (ADR 0025).
 */
export function checkEffect(op: Extract<ClipOp, { op: "effect" }>, film: TimelineV2, facts: FilmFacts): OpRefusal | undefined {
  const refusal = checkBlock(op.block, op.params, op.seconds, facts, false);
  if (refusal !== undefined) return refusal;
  const video = film.segments[0]?.shots.find((s) => s.id === op.clip)?.elements.find((e) => e.kind === "video");
  const have = video === undefined ? undefined : facts.tracks?.get(video.assetId);
  const missing = tracksNeeded((facts.blocks ?? loadBlocks()).get(op.block)!.manifest).filter((k) => have?.has(k) !== true);
  return missing.length === 0 ? undefined : {
    code: "no-track",
    message: `${op.block} follows the clip's ${missing.join(" and ")}, and ${op.clip} has none. Nothing in the studio measures a clip any more (ADR 0050), so this block only works on a film that was measured before.`,
  };
}
