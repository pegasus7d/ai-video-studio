import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/sfx/mlx-stable-audio-3.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/** A fake sidecar stands in for the model: the prompt says on which go it makes a sound, and until then it makes silence. */
const dir = mkdtempSync(join(tmpdir(), "avs-sa3-"));
const ffmpeg = (await resolveFfmpeg()).path;
const [jobsFile, fake, keep] = [join(dir, "jobs.jsonl"), join(dir, "python"), join(dir, "kept")];
writeFileSync(fake, `#!${process.execPath}
import { appendFileSync } from "node:fs";
const jobs = (await Bun.stdin.text()).trim().split("\\n").map((l) => JSON.parse(l));
if (jobs[0].prompt.includes("crash")) { console.log(JSON.stringify({ type: "fatal", error: "no memory" })); process.exit(1); }
console.log(JSON.stringify({ type: "ready", loadMs: 1 }));
for (const j of jobs) {
  appendFileSync(${JSON.stringify(jobsFile)}, JSON.stringify(j) + "\\n");
  const good = j.seed % 100 + 1 >= Number(/go (\\d)/.exec(j.prompt)[1]);
  const src = good ? "aevalsrc='if(between(t,0.5,0.8),0.5*sin(5000*t),0)':s=44100" : "anullsrc=r=44100:cl=stereo";
  Bun.spawnSync([${JSON.stringify(ffmpeg)}, "-y", "-f", "lavfi", "-i", src, "-t", String(j.seconds), "-ac", "2", j.outPath]);
  console.log(JSON.stringify({ type: "result", unitId: j.unitId, ok: true, durationMs: 1 }));
}
`);
chmodSync(fake, 0o755);
const saved = ["AVS_SA3_PYTHON", "AVS_SA3_MODEL", "AVS_SA3_CODE"].map((k) => [k, process.env[k]] as const);
process.env["AVS_SA3_PYTHON"] = fake;
process.env["AVS_SA3_MODEL"] = join(dir, "weights");
process.env["AVS_SA3_CODE"] = join(dir, "code");
afterAll(() => {
  for (const [k, v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(dir, { recursive: true });
});
beforeEach(() => { writeFileSync(jobsFile, ""); rmSync(keep, { recursive: true, force: true }); });

const jobs = () => readFileSync(jobsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { unitId: string; seed: number; prompt: string });
const ask = (unitId: string, prompt: string, more = {}) => ({ unitId, inputHash: "h", seed: 1, input: { from: "made", prompt, seconds: 3, loops: false, take: 1, ...more } });
const run = (units: object[]) => Array.fromAsync(provider.run(units as never, provider.params.parse({ keep }), {
  workDir: dir, signal: new AbortController().signal, report: () => undefined,
  artifactPath: (_s: string, u: string, h: string, ext: string) => join(dir, "out", `${u}-${h}.${ext}`),
} as never));

describe("mlx/stable-audio-3", () => {
  test("declares the stage its directory implies, and that it is heavy", () => {
    expect(provider.meta).toMatchObject({ stage: "sfx", id: "mlx/stable-audio-3", heavy: true });
  });

  test("a good take is trimmed to what is heard, and kept with how it was made", async () => {
    const [r] = await run([ask("sfx-a", "go 1", { hits: 1 })]);
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.out.durationMs).toBeWithin(850, 1050);
    expect(JSON.parse(readFileSync(join(keep, "sfx-a.json"), "utf8"))).toMatchObject({ prompt: "go 1", seed: 100, heard: { events: 1 }, licence: expect.stringContaining("Stability") });
  });

  test("an empty take is made again with another seed, and only that one", async () => {
    const out = await run([ask("sfx-a", "go 1"), ask("sfx-b", "go 2")]);
    expect(out.map((r) => r.ok)).toEqual([true, true]);
    expect(jobs().map((j) => [j.unitId, j.seed])).toEqual([["sfx-a", 100], ["sfx-b", 100], ["sfx-b", 101]]);
  });

  test("made once, it is used again and the model is not asked", async () => {
    await run([ask("sfx-a", "go 1")]);
    writeFileSync(jobsFile, "");
    expect(await run([ask("sfx-a", "go 1")])).toMatchObject([{ ok: true }]);
    expect(jobs()).toEqual([]);
  });

  test("never right: it fails saying why, and nothing is kept", async () => {
    expect(await run([ask("sfx-a", "go 9")])).toMatchObject([{ ok: false, error: expect.stringMatching(/in 3 takes.*empty/u) }]);
    expect(await run([ask("sfx-b", "go 1", { hits: 2 })])).toMatchObject([{ ok: false, error: expect.stringMatching(/1 times, not 2/u) }]);
    expect(readdirSync(keep)).toEqual([]);
  });

  test("a model that will not load fails its sounds, not the film", async () => {
    expect(await run([ask("sfx-a", "crash"), ask("sfx-b", "crash")])).toMatchObject([{ ok: false, error: expect.stringContaining("no memory") }, { ok: false }]);
  });

  test("what is missing is said with what to run", async () => {
    expect(await provider.isAvailable()).toMatchObject({ ok: false, reason: expect.stringContaining("sidecar:install:sa3") });
    mkdirSync(join(dir, "code/scripts"), { recursive: true });
    writeFileSync(join(dir, "code/scripts/sa3_mlx.py"), "");
    expect(await provider.isAvailable()).toMatchObject({ ok: false, reason: expect.stringContaining("dit_medium_f16.npz") });
    expect(existsSync(keep)).toBe(false);
  });
});
