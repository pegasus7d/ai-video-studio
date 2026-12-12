import type { Artifact } from "@core/db/schema.ts";
import { outOf } from "@core/manifest.ts";
import { unit } from "@core/stage.ts";
import type { WorkUnit } from "@core/provider.ts";
import { IngestOut } from "@stages/ingest/schema.ts";

/**
 * One analysis unit per ingested clip (plan 07 §4.7), for `shots`, `landmarks` and
 * `matte` alike. The input is the clip's stored copy and nothing else, and the seed
 * is 0: analysis is a measurement, so a re-style — another seed, canvas or block
 * param — reuses every track. The copy's path carries the clip's content hash
 * (`ingest` keys it by name and sha256), so replacing the footage re-measures it.
 * ponytail: renaming a clip also re-measures it; key on sha256 alone if that bites.
 */
export function clipUnits<K extends string>(
  kind: K, upstream: ReadonlyArray<Artifact>,
): ReadonlyArray<WorkUnit<{ clipPath: string; durationMs: number }>> {
  return upstream
    .filter((a) => a.stage === "ingest")
    .map((a) => ({ index: a.unitId.split("-").at(-1) ?? "0000", out: outOf(a, IngestOut) }))
    .sort((a, b) => a.index.localeCompare(b.index))
    .map(({ index, out }) => unit(`${kind}-${index}`, { clipPath: out.clipPath, durationMs: out.durationMs }, 0));
}
