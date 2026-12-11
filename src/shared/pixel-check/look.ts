import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Timeline } from "@core/timeline.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { openComposition, type CompositionPage } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { sampleAt } from "@shared/pixel-check/audit.ts";
import type { Box } from "@shared/pixel-check/findings.ts";

/**
 * `look_film`'s three contact sheets (plan 07 §4.0, [HF §C]): one frame per shot, a
 * strip across each seam, and the shot frames again at phone width. The sheets are
 * for the person; the 7B is text-only and gets `boxes` — what was drawn where.
 *
 * Tiled by ffmpeg's `tile` filter: no image library for a grid of JPEGs.
 */
/** ours: a phone held upright is ~390 CSS px wide. */
export const PHONE_WIDTH = 390;
/** ours: a seam strip is the frame before, at, and after the cut. */
const SEAM_OFFSETS = [-200, 0, 200];
const COLUMNS = 4;

export interface LookResult {
  readonly sheets: Partial<Record<"shots" | "seams" | "phone", string>>;
  readonly boxes: ReadonlyArray<{ atMs: number; units: ReadonlyArray<{ id: string; text: string; box: Box }> }>;
}

async function frames(page: CompositionPage, times: ReadonlyArray<number>, dir: string, kind: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const [i, ms] of times.entries()) {
    await page.seek(ms / 1000);
    await writeFile(join(dir, `${kind}-${String(i).padStart(3, "0")}.jpg`), await page.shot());
  }
}

async function tile(dir: string, kind: string, n: number, columns: number, width: number, out: string): Promise<string> {
  const bin = (await resolveFfmpeg()).path;
  await runOrThrow(bin, ["-y", "-v", "error", "-start_number", "0",
    "-i", join(dir, `${kind}-%03d.jpg`),
    "-vf", `scale=${width}:-2,tile=${columns}x${Math.ceil(n / columns)}`, "-frames:v", "1", out]);
  return out;
}

export async function lookSheets(t: Timeline, opts: { dir: string; assetBase: string }): Promise<LookResult> {
  const seg = t.segments[0];
  if (seg === undefined) return { sheets: {}, boxes: [] };
  const mids = seg.shots.map((s) => Math.round(s.startMs + s.durationMs / 2));
  const seams = seg.shots.slice(1).flatMap((s) => SEAM_OFFSETS.map((d) => Math.max(0, s.startMs + d)));
  const { page } = await stageComposition(join(opts.dir, "composition"), t, opts.assetBase);
  const framesDir = join(opts.dir, "frames");
  const open = (scale: number) => openComposition({ url: `file://${page}`,
    width: t.canvas.width, height: t.canvas.height, deviceScaleFactor: scale });

  const full = await open(1);
  const boxes: LookResult["boxes"][number][] = [];
  try {
    await frames(full, mids, framesDir, "shots");
    await frames(full, seams, framesDir, "seams");
    for (const at of mids) {
      const s = await sampleAt(full, at);
      boxes.push({ atMs: at, units: s.units.map(({ id, text, box }) => ({ id, text, box })) });
    }
  } finally { await full.close(); }

  const phone = await open(PHONE_WIDTH / t.canvas.width);
  try { await frames(phone, mids, framesDir, "phone"); } finally { await phone.close(); }

  const sheets: LookResult["sheets"] = {
    shots: await tile(framesDir, "shots", mids.length, COLUMNS, 480, join(opts.dir, "shots.jpg")),
    phone: await tile(framesDir, "phone", mids.length, COLUMNS, PHONE_WIDTH, join(opts.dir, "phone.jpg")),
    ...(seams.length === 0 ? {} : {
      seams: await tile(framesDir, "seams", seams.length, SEAM_OFFSETS.length, 480, join(opts.dir, "seams.jpg")),
    }),
  };
  return { sheets, boxes };
}
