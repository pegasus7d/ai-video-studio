import type { EditOp } from "@/lib/edit-types";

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
  if (op.op === "captions") return `Captions ${op.show}`;
  // The server's own sentence for a clip op is on the staged card; the history needs only the gist.
  if (op.op === "music") return op.on === false ? "No music" : "Music under the film";
  if (!("shot" in op)) return `${op.op} ${op.clip ?? op.into ?? op.over ?? ""}`.trim();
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
    case "animate": return op.on ? `Animate shot ${n}` : `Shot ${n} stays a still`;
  }
}
