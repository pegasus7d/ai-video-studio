import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand, runOrThrow } from "@core/sidecar.ts";
import { clipGain, clipLoudness, readLufs } from "@shared/audio-graph.ts";
import { checkClipOps } from "@shared/edit-check.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/** Joined clips are as loud as each other: three H3 reels were 6.6 LU apart, which is a jump at a cut. */
const dir = mkdtempSync(join(tmpdir(), "level-"));
let ffmpeg = "";
/** dBFS of a tone; undefined: no sound in the sound track. */
const LEVELS = [-13, -20, -8, undefined] as const;
const file = (i: number) => join(dir, `${i}.wav`);
beforeAll(async () => {
  ffmpeg = (await resolveFfmpeg()).path;
  await Promise.all(LEVELS.map((db, i) => runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i",
    db === undefined ? "anullsrc=r=48000:d=3" : `sine=1000:r=48000:d=3,volume=${db + 18}dB`, file(i)])));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const film = (lufs: ReadonlyArray<number | undefined>) => buildFootage({
  canvas: { width: 1080, height: 1920, fps: 24 }, assets: Object.fromEntries(lufs.map((_, i) => [`clip-000${i}`, file(i)])),
  clips: lufs.map((l, i) => ({ assetId: `clip-000${i}`, durationMs: 3000, hasAudio: true, ...(l === undefined ? {} : { measured: { lufs: l } }) })),
});

test("clips far apart come out within 2 LU of each other, and silence stays silence", async () => {
  const lufs = await Promise.all(LEVELS.map((_, i) => clipLoudness(ffmpeg, file(i))));
  const loud = lufs.slice(0, 3) as number[];
  expect(Math.max(...loud) - Math.min(...loud)).toBeGreaterThan(10);
  expect(lufs[3]).toBeUndefined();
  const gains = film(lufs).audio.map((a) => a.gainDb);
  expect(gains[3]).toBe(0);
  const after = await Promise.all([0, 1, 2].map(async (i) => readLufs((await runCommand(ffmpeg, ["-hide_banner", "-nostats", "-i", file(i), "-af", `volume=${gains[i]}dB,ebur128=framelog=quiet`, "-f", "null", "-"])).stderr)!));
  expect(Math.max(...after) - Math.min(...after)).toBeLessThan(2);
});

test("a quiet room is not blown up", () => {
  expect(clipGain(-55)).toBe(10);
  expect(clipGain(undefined)).toBe(0);
});

test("a level a person sets counts from there: 6 dB down is quieter than the others, however loud the file was", () => {
  const r = checkClipOps(film([-20, -8]), [{ op: "audio", clip: "clip-0001", keep: true, gainDb: -6 }]);
  expect(r.ok && r.timeline.audio.map((a) => a.gainDb)).toEqual([6, -12]);
});
