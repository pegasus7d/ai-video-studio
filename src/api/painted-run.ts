import { kindOf } from "@api/upload-kinds.ts";
import { pathOf } from "@api/upload-store.ts";
import { attachedSeries } from "@api/attached-series.ts";
import { loadProfile } from "@core/config/load.ts";
import { paintedIn, paintedSaid } from "@shared/painted-intent.ts";
import { loadSeries } from "@shared/series.ts";

/** The one profile that paints, and the one shape and frame rate it has. */
export const PAINTED = { profileId: "animated-3d", formatId: "animated" } as const;

export type PaintedRun =
  | { readonly ok: true; readonly topic: string; readonly quality: "preview" | "final"; readonly series?: string; readonly says: string }
  | { readonly ok: false; readonly reason: string };

/**
 * A request for a painted film (ADR 0043), made ready: who and where from the attached pictures, else
 * the profile's own series, and what the reply says about it. Undefined when it asks for another kind of film.
 */
export async function paintedRun(o: {
  said: string; topic: string; minutes: number; attachments: ReadonlyArray<string>; threadId?: string | undefined; root?: string;
}): Promise<PaintedRun | undefined> {
  const pictures = o.attachments.filter((a) => kindOf(a) === "image");
  const asked = paintedIn(o.said, o.topic, pictures.length > 0);
  if (asked === undefined) return undefined;
  const { providers } = await loadProfile(`profiles/${PAINTED.profileId}.yaml`);
  const cost = paintedSaid({ minutes: o.minutes, takes: Number(providers["sdcpp/minimax-h3"]?.["takes"] ?? 2), full: asked.full });
  const ready = { ok: true as const, topic: asked.topic, quality: asked.full ? "final" as const : "preview" as const };

  if (pictures.length === 0 || o.threadId === undefined) {
    const own = Object.keys(loadSeries(String(providers["ollama/h3-shots"]?.["series"])).characters).join(" and ");
    return { ...ready, says: `9:16, with ${own}, as no pictures came with it — ${cost}` };
  }
  const files = pictures.flatMap((name) => pathOf(o.root ?? "uploads", o.threadId!, name) ?? []);
  const made = await attachedSeries(files, asked.topic);
  return made.ok ? { ...ready, series: made.bible, says: `9:16, ${made.said}, from your pictures — ${cost}` } : made;
}
