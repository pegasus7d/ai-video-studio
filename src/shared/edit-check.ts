import type { ShotOp as EditOp } from "@core/edits.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { ClipOpInput } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { applyClipOps, ClipRefusal, type ClipRefusalCode } from "@shared/clip-apply.ts";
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
  readonly code: "shorter-than-narration" | "no-such-shot" | "would-empty-video";
  /** For a person. Carries the numbers, because they have to decide what to do next. */
  readonly message: string;
}

/** `shot-0099` -> 100, the number the person sees. */
const human = (id: string): string => {
  const m = /^shot-(\d+)$/u.exec(id);
  return m === null ? id : String(Number(m[1]) + 1);
};

export function checkOp(op: EditOp, shots: ReadonlyArray<ShotFacts>): OpRefusal | undefined {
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
