import type { Db } from "@core/db/client.ts";
import { artifactsUsedBy, outOf } from "@core/manifest.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";

/** One line of a film: who says it, the voice the cast gave them, and the voice that was recorded. */
export interface CastLine { readonly line: number; readonly who: string; readonly assigned: string; readonly spoken: string | undefined; readonly ok: boolean }

/** After a film: did each character's lines come out in their own voice? From what the voice tool recorded for each line, reused ones too. */
export function castCheck(db: Db, runId: string): CastLine[] {
  const used = artifactsUsedBy(db, runId);
  const spoken = new Map(used.filter((a) => a.stage === "tts").map((a) => [a.unitId, outOf(a, TtsOut).voice]));
  return used.filter((a) => a.stage === "beats").flatMap((a) => outOf(a, BeatsOut).beats).flatMap(({ index, shot }) => {
    const { who, voice } = shot?.talk ?? {};
    if (who === undefined || voice === undefined) return [];
    const heard = spoken.get(`tts-${String(index).padStart(4, "0")}`);
    return [{ line: index + 1, who, assigned: voice, spoken: heard, ok: heard === voice }];
  });
}
