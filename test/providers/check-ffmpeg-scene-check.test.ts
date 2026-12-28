import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import provider from "@providers/check/ffmpeg-scene-check.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { faultsOf } from "@shared/film-measure.ts";

const dir = mkdtempSync(join(tmpdir(), "check-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const { path: ffmpeg } = await resolveFfmpeg();
const shots = [{ index: 10, startMs: 0, durationMs: 2000 }, { index: 20, startMs: 2000, durationMs: 4000 }];

test("what ffmpeg says becomes a time and a fault; a freeze still going at the end counts too", () => {
  const said = ["[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 2.5", "[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 1.4",
    "[blackdetect @ 0x2] black_start:4 black_end:4.5 black_duration:0.5", "[silencedetect @ 0x3] silence_start: -0.01", "[silencedetect @ 0x3] silence_end: 1.2 | silence_duration: 1.2",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 7"].join("\n");
  expect(faultsOf(said, 10_000)).toEqual([
    { kind: "silent", atMs: 0, ms: 1210 }, { kind: "frozen", atMs: 2500, ms: 1400 }, { kind: "black", atMs: 4000, ms: 500 }, { kind: "frozen", atMs: 7000, ms: 3000 },
  ]);
});

describe("ffmpeg/scene-check on a real little film", () => {
  const film = async (name: string, video: string, audio: string) => {
    const path = join(dir, `${name}.mp4`);
    await runOrThrow(ffmpeg, ["-y", "-v", "error", "-f", "lavfi", "-i", video, "-f", "lavfi", "-i", audio, "-t", "6", "-pix_fmt", "yuv420p", "-c:a", "aac", path]);
    return path;
  };
  const check = async (videoPath: string, over: object = {}, judged = "") => {
    const judge = { meta: { id: "t/judge", stage: "judge" }, params: { parse: () => ({}) }, isAvailable: async () => ({ ok: true }),
      async *run(units: Array<{ unitId: string }>) { for (const u of units) yield { unitId: u.unitId, ok: true, paths: [], out: { seen: "she stands still", asked: "a woman turning away", subject: false, people: true, text: false, problems: ["subject"] } }; } };
    const ctx = { workDir: dir, report: () => {}, request: { topic: "t" }, paramsFor: () => ({}), providersFor: () => [judge], artifactPath: (s: string, u: string, h: string, e: string) => join(dir, `${s}-${u}-${h}.${e}`) } as never;
    const inputHash = videoPath.split("/").at(-1)!;
    for await (const r of provider.run([{ unitId: "check-0000", input: { videoPath, shots, ...over }, inputHash, seed: 0 }], provider.params.parse({ judgeProvider: judged }), ctx)) { if (r.ok) return r.out; throw new Error(r.error); }
    throw new Error("nothing came");
  };
  test("a quiet film comes out at -16 LUFS with its peak under -1 dB, and nothing wrong", async () => {
    const out = await check(await film("quiet", "testsrc2=s=320x180:r=24", "sine=f=300,volume=-20dB"));
    expect(Math.abs(out.lufs + 16)).toBeLessThan(0.6);
    expect(out.peakDb).toBeLessThanOrEqual(-1);
    expect(out.findings).toEqual([]);
    expect(out.shots).toEqual(shots);
    expect(existsSync(out.sheetPath!)).toBe(true);
  }, 30_000);
  test("a picture that stands still and a silence are each said with their shot", async () => {
    const out = await check(await film("still", "testsrc2=s=320x180:r=24,loop=loop=-1:size=1:start=72,trim=0:6", "sine=f=300,volume='if(lt(t,1.2),0,1)':eval=frame"));
    expect(out.findings.map((f) => [f.level, f.shot])).toEqual([["wrong", 10], ["wrong", 20]]);
    expect(out.findings.map((f) => f.what).join()).toMatch(/silent.*stands still/u);
  }, 30_000);
  test("a painted shot the judge does not find the plan in is one to look at, not one that stops the film", async () => {
    const path = await film("painted", "testsrc2=s=320x180:r=24", "sine=f=300");
    const out = await check(path, { shots: [shots[0], { ...shots[1], painted: { clipPath: path, about: "she turns away" } }] }, "t/judge");
    expect(out.findings).toEqual([{ level: "look", atMs: 2000, shot: 20, what: expect.stringMatching(/she turns away.*she stands still/u) }]);
  }, 30_000);
});
