import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { clipWords } from "@shared/clip-intent.ts";
import { measureClip } from "@shared/clip-measure.ts";
import { liveSpan } from "@shared/dead-time.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/** "Trim the dead air": the wait before a line goes, a shot where something happens is left alone. */
const dir = mkdtempSync(join(tmpdir(), "dead-"));
let ffmpeg = "";
const file = (n: string) => join(dir, `${n}.mp4`);
const STILL = "color=gray:s=160x284:r=24:d=5";
/** A box that slides along from `a` to `b` seconds. */
const moves = (a: number, b: number) => `color=gray:s=160x284:r=24:d=5[g];color=red:s=60x60:r=24:d=5[r];[g][r]overlay=x='20*clip(t-${a},0,${b - a})':y=50:shortest=1`;
const tone = (a: number, b: number) => `sine=300:r=48000:d=5,volume='if(between(t,${a},${b}),1,0)':eval=frame`;
const SHOTS: Record<string, [string, string | undefined]> = {
  waits: [STILL, tone(2, 4)], quietMoving: [moves(0, 5), "anullsrc=r=48000:d=5"], movesLate: [moves(1.5, 3.5), undefined], dead: [STILL, undefined],
};
beforeAll(async () => {
  ffmpeg = (await resolveFfmpeg()).path;
  await Promise.all(Object.entries(SHOTS).map(([n, [v, a]]) => runOrThrow(ffmpeg, ["-v", "error", "-filter_complex", `${v}[v]${a === undefined ? "" : `;${a}[a]`}`,
    "-map", "[v]", ...(a === undefined ? [] : ["-map", "[a]"]), "-t", "5", "-pix_fmt", "yuv420p", file(n)])));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const measure = (n: string) => measureClip(ffmpeg, file(n), { durationMs: 5000, hasAudio: SHOTS[n]![1] !== undefined });
const near = (got: number | undefined, want: number) => expect(Math.abs((got ?? NaN) - want)).toBeLessThanOrEqual(150);

test("a shot is alive while something moves or is heard, and only then", async () => {
  const [waits, quiet, late, dead] = await Promise.all(["waits", "quietMoving", "movesLate", "dead"].map(measure));
  near(waits!.live?.startMs, 2000); near(waits!.live?.endMs, 4000);
  near(waits!.speech?.startMs, 2000);
  expect(quiet!.live).toEqual({ startMs: 0, endMs: 5000 });
  near(late!.live?.startMs, 1500); near(late!.live?.endMs, 3500);
  expect(dead).toEqual({});
}, 30_000);

const source = (words: Array<[number, number]>, speech?: [number, number]) => ({ durationMs: 5000, hasAudio: true,
  words: words.map(([startMs, endMs]) => ({ word: "x", startMs, endMs })),
  measured: { live: { startMs: 0, endMs: 5000 }, ...(speech === undefined ? {} : { speech: { startMs: speech[0], endMs: speech[1] } }) } });

test("a spoken clip starts a breath before its line, where the sound says the line is", () => {
  expect(liveSpan(source([[0, 3100], [3100, 4000]], [2900, 4200]), 0, 5000)).toEqual({ inMs: 2600, outMs: 4500 });
});

test("a second sentence after a long pause is not taken for dead time", () => {
  expect(liveSpan(source([[500, 1000], [3000, 4000]], [500, 1000]), 0, 5000)).toEqual({ inMs: 200, outMs: 4300 });
});

const IDS = ["clip-0000", "clip-0001"], NAMES = ["juno.mp4", "spiderman.mp4"];
const spans = [{ inMs: 0, durationMs: 5000, rate: 1, live: { inMs: 2600, outMs: 4500 } }, { inMs: 0, durationMs: 5000, rate: 1, live: { inMs: 0, outMs: 5000 } }];
const [start, end] = [{ op: "trim", clip: "clip-0000", edge: "start", toMs: 2600 }, { op: "trim", clip: "clip-0000", edge: "end", toMs: 4500 }];

test("the words for it become trims, of the clips and the ends they name", () => {
  for (const [said, ops] of [
    ["trim the dead air", [start, end]], ["cut the dead time from each clip", [start, end]],
    ["remove the dead air at the start", [start]], ["trim the dead time off the end of the first clip", [end]],
    ["trim the dead air from the Juno clip", [start, end]],
  ] as const) expect(clipWords(said, IDS, NAMES, spans)).toEqual({ ops: [...ops], rest: "" } as never);
});

test("no dead time is an answer, not a question for a model", () => {
  const read = clipWords("trim the dead air from the second clip", IDS, NAMES, spans);
  expect(read).toMatchObject({ ops: [], rest: "" });
  expect(read.nothing).toMatch(/no dead time/iu);
});

test("what is not understood, or not measured yet, is handed on whole", () => {
  expect(clipWords("trim the dead air but keep the birds", IDS, NAMES, spans).rest).toBe("trim the dead air but keep the birds");
  expect(clipWords("trim the dead air", IDS, NAMES).rest).toBe("trim the dead air");
});
