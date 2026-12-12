import { readFileSync } from "node:fs";
import type { z } from "zod";
import type { ComposeIn } from "@stages/compose/schema.ts";
import { isAbsolute, join, relative } from "node:path";
import type { Artifact } from "@core/db/schema.ts";
import { outOf } from "@core/manifest.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { checkEffects } from "@shared/film-check/effects.ts";
import type { FilmFinding } from "@shared/film-check/rules.ts";
import { IngestOut } from "@stages/ingest/schema.ts";
import { CameraOut, LandmarksOut, MatteOut } from "@shared/tracks.ts";

/**
 * A footage film's analyses as compose sees them (plan 07 §4.7, ADR 0025): per clip,
 * the `landmarks`, `matte` and `camera` that resolved anything, as paths in the artifact store.
 * An analysis that measured nothing is left out, so `effect` refuses and the film rule
 * reports it, instead of an effect following an empty track in silence.
 */
type Analysis = NonNullable<z.infer<typeof ComposeIn>["analysis"]>;

export function analysisOf(upstream: ReadonlyArray<Artifact>, artifactsDir: string): Analysis {
  const out: Analysis = {};
  const clip = (a: Artifact) => (out[`clip-${a.unitId.split("-").at(-1)}`] ??= {});
  for (const a of upstream) {
    if (a.stage === "landmarks") {
      const o = outOf(a, LandmarksOut);
      if (o.measured > 0) clip(a).landmarks = relative(artifactsDir, o.tracksPath);
    }
    if (a.stage === "ingest") {
      const o = outOf(a, IngestOut);
      clip(a).size = { width: o.width, height: o.height };
    }
    if (a.stage === "camera") {
      const o = outOf(a, CameraOut);
      if (o.measured > 0) clip(a).camera = relative(artifactsDir, o.cameraPath);
    }
    if (a.stage === "matte") {
      const o = outOf(a, MatteOut);
      if (o.measured > 0) Object.assign(clip(a), { matte: relative(artifactsDir, o.maskPath), coverage: { fps: o.fps, coverage: o.coverage } });
    }
  }
  return out;
}

/** `checkEffects` over the files the Timeline names. */
export function effectFindings(t: TimelineV2, analysis: Analysis | undefined, artifactsDir: string): FilmFinding[] {
  if (analysis === undefined) return [];
  const path = (id: string) => { const rel = t.assets[id] ?? id; return isAbsolute(rel) ? rel : join(artifactsDir, rel); };
  const coverage = new Map(Object.values(analysis).flatMap((a) => (a.matte === undefined || a.coverage === undefined ? [] : [[a.matte, a.coverage] as const])));
  return checkEffects(t,
    (id) => JSON.parse(readFileSync(path(id), "utf8")) as unknown,
    (id) => coverage.get(t.assets[id] ?? ""));
}
