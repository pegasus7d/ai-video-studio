import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blockIds, loadBlock, BLOCKS_DIR } from "@core/block.ts";
import { hashBytes } from "@core/hash.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { openComposition } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";

/**
 * `blocks:check`, the half that needs Chrome: each block with its defaults, drawn
 * through the real v2 builder over a plain backdrop, rendered twice. A frame that
 * differs between the two is a block that reads the clock or the dice in a way the
 * static contract missed; a frame that never differs from the empty backdrop is a
 * block that draws nothing. Both fail.
 */
const CANVAS = { width: 640, height: 360, fps: 30 };
const STEP_S = 0.25;

export function demoFilm(id: string, startMs = 250): TimelineV2 {
  const { manifest } = loadBlock(BLOCKS_DIR, id);
  const durationMs = Math.max(2000, Math.round(manifest.duration.min * 1000));
  const full = { x: 0, y: 0, w: 1, h: 1 };
  return TimelineV2.parse({
    version: 2, canvas: CANVAS, assets: {},
    segments: [{
      id: "body", kind: "body", startMs: 0, durationMs: startMs + durationMs,
      shots: [{ id: "bg", startMs: 0, durationMs: startMs + durationMs,
        elements: [{ id: "bg", kind: "solid", color: "#2a2d34", startMs: 0, durationMs: startMs + durationMs, z: 0, frame: full }] }],
      overlays: [{ id: id, kind: "block", blockId: id, startMs, durationMs, z: 10, frame: full }],
      captions: { cues: [] },
    }],
    audio: [],
  });
}

async function frameHashes(page: string, durationS: number): Promise<string[]> {
  const browser = await openComposition({ url: `file://${page}`, width: CANVAS.width, height: CANVAS.height });
  try {
    const out: string[] = [];
    for (let t = 0; t <= durationS + 1e-9; t += STEP_S) {
      await browser.seek(t);
      out.push(hashBytes(await browser.png()));
    }
    return out;
  } finally {
    await browser.close();
  }
}

export async function blockRenderProblems(ids = blockIds()): Promise<string[]> {
  const problems: string[] = [];
  for (const id of ids) {
    const dir = mkdtempSync(join(tmpdir(), `avs-block-${id}-`));
    try {
      const film = demoFilm(id);
      const { page } = await stageComposition(dir, film, `file://${dir}`);
      const seconds = (film.segments[0]?.durationMs ?? 0) / 1000;
      const [a, b] = [await frameHashes(page, seconds), await frameHashes(page, seconds)];
      const differ = a.flatMap((h, i) => (h === b[i] ? [] : [(i * STEP_S).toFixed(2)]));
      if (differ.length > 0) problems.push(`${id}: not deterministic — frames at ${differ.join(", ")} s differ between two renders`);
      if (a.slice(1).every((h) => h === a[0])) problems.push(`${id}: draws nothing — every frame equals the empty backdrop`);
    } catch (err) {
      problems.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return problems;
}
