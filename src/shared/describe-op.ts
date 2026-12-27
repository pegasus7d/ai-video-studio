/**
 * An op, in the words the person used.
 *
 * Lives in shared/ rather than only in the UI because the chat answers with the
 * same sentence the editor shows on its card, and two copies would drift into two
 * vocabularies for one product.
 */
import { isClipOp, type EditOp } from "@core/edits.ts";
import type { ClipOp } from "@core/clip-ops.ts";
import { MINUTES_PER_SHOT } from "@shared/animate.ts";

/** `shot-0011` -> 12. Ids are zero-based; people count from one. */
export function shotNumber(id: string): number | undefined {
  const m = /^shot-(\d+)$/u.exec(id);
  return m === null ? undefined : Number(m[1]) + 1;
}

const MOTION_WORDS: Record<string, string> = {
  still: "holds still",
  zoomIn: "zooms in",
  zoomOut: "zooms out",
  panLeft: "pans left",
  panRight: "pans right",
};

/**
 * An op, in the words the person used.
 *
 * A staged card is a confirmation, and a confirmation nobody can read is not one —
 * `{"op":"retime","shot":"shot-0001","seconds":9}` is a puzzle, "Shot 2 runs 9s" is
 * a thing you can agree or disagree with at a glance.
 */
export function describeOp(op: EditOp): string {
  if (isClipOp(op)) return describeClipOp(op);
  if (op.op === "captions") return `Captions ${op.show}`;
  if (op.op === "overlay") return `${op.block} at ${op.at}s for ${op.seconds}s`;
  const n = shotNumber(op.shot) ?? op.shot;
  switch (op.op) {
    case "retime": return `Shot ${n} runs ${op.seconds}s`;
    // Says what goes with it: that the narration disappears too is the part people
    // do not expect.
    case "cut": return `Cut shot ${n}, with its narration`;
    case "motion": return `Shot ${n} ${MOTION_WORDS[op.preset] ?? op.preset}`;
    case "level": return `Shot ${n} ${op.gainDb >= 0 ? "louder" : "quieter"} ` +
      `(${op.gainDb >= 0 ? "+" : ""}${op.gainDb}dB)`;
    case "caption": return `Shot ${n} caption: "${op.was}" to "${op.text}"`;
    case "title": return `Shot ${n} titled "${op.text}" (${op.as})`;
    case "animate": return op.on
      ? `Animate shot ${n} — about +${MINUTES_PER_SHOT} min (estimate)`
      : `Shot ${n} stays a still`;
  }
}

/** Clip ids as the names of the files they are: an id is what the ops use, not what a person calls it. A split's piece keeps its id. */
export const inNames = (said: string, nameOf: (id: string) => string | undefined): string =>
  said.replace(/\bclip-\d{4}\b(?!\.\d)/gu, (id) => nameOf(id) ?? id);

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

/** A clip op, by the clip's stable id — what the listing shows, so the card and the film agree. */
function describeClipOp(op: ClipOp): string {
  switch (op.op) {
    case "trim": return `${op.clip} now ${op.edge === "start" ? "starts" : "ends"} at ${secs(op.toMs)} of its source`;
    case "split": return `Split ${op.clip} ${secs(op.atMs)} in`;
    case "move": return op.after === "start" ? `${op.clip} first` : `${op.clip} after ${op.after}`;
    case "delete": return `Delete ${op.clip}`;
    case "speed": return `${op.clip} at ${op.rate}x${op.rate === 1 ? "" : ", without its sound"}`;
    case "place": return `${op.asset} in the ${op.slot} corner over ${op.over}${op.seconds === undefined ? "" : ` for ${op.seconds}s`}`;
    case "transition": return `${op.kind} into ${op.into} (${op.ms} ms${op.kind === "cut" ? "" : "; the film is that much shorter"})`;
    case "lead": return op.ms > 0 ? `${op.clip} is heard ${op.ms} ms before it is seen` : `${op.clip} is heard ${-op.ms} ms into the next clip`;
    case "audio": return `${op.clip} ${op.keep ? "keeps its sound" : "muted"}${op.gainDb === undefined ? "" : ` at ${op.gainDb}dB`}`;
    case "music": return op.on ? `Music under the film${op.mood === undefined ? "" : `, ${op.mood}`}${op.gainDb === undefined || op.gainDb === 0 ? "" : op.gainDb > 0 ? ", louder" : ", quieter"}` : "No music";
    case "effect": return `${op.block} on ${op.clip} from ${secs(op.fromMs)} for ${op.seconds}s`;
    case "cut_words": return op.remove === "silences" ? `Long pauses cut out of ${op.clip}` : `Cut ${typeof op.remove === "string" ? (op.remove === "fillers" ? op.remove : `"${op.remove}"`) : `${secs(op.remove.fromMs)}–${secs(op.remove.toMs)}`} from ${op.clip}`;
  }
}
