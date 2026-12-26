import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import provider from "@providers/music/mlx-ace-step-1.5.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { BED_LUFS, loudnessOf } from "@shared/music-bed.ts";
import { MOODS } from "@shared/mood.ts";

/**
 * mlx/ace-step-1.5 (ADR 0035) with a fake sidecar standing in for the model: what is asked of
 * it, and what is made of the take it returns. The take is a tone, or silence when told so.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-ace-"));
const ffmpeg = (await resolveFfmpeg()).path;
const jobsFile = join(dir, "jobs.jsonl");
const fake = join(dir, "python");
writeFileSync(fake, `#!${process.execPath}
import { appendFileSync } from "node:fs";
const jobs = (await Bun.stdin.text()).trim().split("\\n").map((l) => JSON.parse(l));
console.log(JSON.stringify({ type: "ready", loadMs: 1 }));
for (const j of jobs) {
  appendFileSync(${JSON.stringify(jobsFile)}, JSON.stringify(j) + "\\n");
  if (j.seed === 13) { console.log(JSON.stringify({ type: "fatal", error: "no memory" })); process.exit(1); }
  const src = j.seed === 666 ? "anullsrc=r=48000:cl=stereo" : "sine=frequency=300:sample_rate=48000";
  Bun.spawnSync([${JSON.stringify(ffmpeg)}, "-y", "-f", "lavfi", "-i", src, "-t", String(j.seconds), "-ac", "2", j.outPath]);
  console.log(JSON.stringify({ type: "result", unitId: j.unitId, ok: true, durationMs: 1, audioDurationMs: j.seconds * 1000 }));
}
`);
chmodSync(fake, 0o755);
const saved = { python: process.env["AVS_ACE_PYTHON"], model: process.env["AVS_ACE_MODEL"] };
process.env["AVS_ACE_PYTHON"] = fake;
process.env["AVS_ACE_MODEL"] = join(dir, "weights");
afterAll(() => {
  for (const [k, v] of [["AVS_ACE_PYTHON", saved.python], ["AVS_ACE_MODEL", saved.model]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

const ctx = {
  workDir: dir, signal: new AbortController().signal, report: () => undefined,
  artifactPath: (_s: string, u: string, h: string, ext: string) => join(dir, "out", `${u}-${h}.${ext}`),
} as never;
const run = async (durationMs: number, params = {}, seed = 7, hash = "h") => {
  const out = [];
  const unit = { unitId: "music-0000", inputHash: hash, seed, input: { durationMs, mood: "calm", gainDb: -17 } };
  for await (const r of provider.run([unit] as never, provider.params.parse(params), ctx)) out.push(r);
  const job = JSON.parse(readFileSync(jobsFile, "utf8").trim().split("\n").at(-1)!) as Record<string, unknown>;
  return { result: out[0]!, job };
};

describe("mlx/ace-step-1.5", () => {
  test("declares the stage its directory implies, and that it is heavy", () => {
    expect(provider.meta.stage).toBe("music");
    expect(provider.meta.id).toBe("mlx/ace-step-1.5");
    expect(provider.meta.heavy).toBe(true);
  });

  test("a bed as long as the film, at the bed loudness, with the stage's gain left to the timeline", async () => {
    const { result, job } = await run(12_300, { mood: "tense" });
    if (!result.ok) throw new Error(result.error);
    expect(job).toMatchObject({ ...MOODS.tense, seconds: 19, seed: 7 });
    expect(result.out).toMatchObject({ durationMs: 12_300, gainDb: -17 });
    expect(Math.abs((await loudnessOf(ffmpeg, result.out.audioPath)) - BED_LUFS)).toBeLessThan(1);
  }, 30_000);

  test("a long film is not asked for in one take: the model's memory grows with it", async () => {
    const { result, job } = await run(45_000, { maxTakeSeconds: 20 }, 7, "long");
    expect(job["seconds"]).toBe(20);
    if (!result.ok) throw new Error(result.error);
    const probe = Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", result.out.audioPath]);
    expect(Number(probe.stdout.toString())).toBeCloseTo(45, 1);
  }, 30_000);

  test("the sidecar cuts the dead tail off a take: the model stops early and pads with silence", () => {
    // Run on the real function, with numpy from the ACE venv; skipped where that is not installed.
    const py = "sidecars/.venv-ace/bin/python";
    if (!existsSync(py)) return;
    const code = `
import os, sys
os.environ["AVS_ACE_WORK"] = "/tmp"
sys.path.insert(0, "sidecars")
import numpy as np
from mlx_ace import live
rate = 48000
tone = np.sin(np.arange(rate * 10) / 20)[:, None].repeat(2, 1)
tone[rate * 8:] *= 1e-4
tone[rate * 3:rate * 4] = 0
print(len(live(tone, rate)) / rate, file=sys.stderr)`;
    const res = Bun.spawnSync([py, "-I", "-c", code.replace('"sidecars"', JSON.stringify(`${process.cwd()}/sidecars`))]);
    expect(Number(res.stderr.toString().trim().split("\n").at(-1))).toBeCloseTo(8, 1);
  }, 30_000);

  test("a silent take is a failure, so the chain falls back to ffmpeg/bed", async () => {
    const { result } = await run(12_000, {}, 666, "silent");
    expect(result.ok).toBe(false);
  }, 30_000);

  test("a model that will not load fails its unit, not the film: ffmpeg/bed is next in the chain", async () => {
    const { result } = await run(12_000, {}, 13, "fatal");
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("no memory") });
  }, 30_000);

  test("a machine too small for it passes: the Governor would throw, and take the film with it", async () => {
    const small = spyOn(os, "totalmem").mockReturnValue(16 * 1024 ** 3);
    try {
      const said = await provider.isAvailable();
      expect(said).toMatchObject({ ok: false, reason: expect.stringContaining("13 GB") });
    } finally { small.mockRestore(); }
  });

  test("a mood off the list is refused by the profile, not passed to the model", () => {
    expect(() => provider.params.parse({ mood: "like Hans Zimmer" })).toThrow();
  });

  test("missing weights are named, with a download that leaves the 1.7B language model out", async () => {
    const before = await provider.isAvailable();
    expect(before.ok).toBe(false);
    if (!before.ok) expect(before.reason).toContain('--exclude "acestep-5Hz-lm-1.7B/*"');
    for (const f of ["acestep-v15-turbo/model.safetensors", "vae/diffusion_pytorch_model.safetensors", "Qwen3-Embedding-0.6B/model.safetensors"]) {
      mkdirSync(join(dir, "weights", f, ".."), { recursive: true });
      writeFileSync(join(dir, "weights", f), "");
    }
    expect((await provider.isAvailable()).ok).toBe(true);
  });
});
