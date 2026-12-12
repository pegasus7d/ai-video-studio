import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * mlx/wan2.2-ti2v-5b (ADR 0027): one image-to-video clip per animated beat. A fake
 * sidecar records the jobs and answers them, so no model loads: what is tested is what
 * the provider asks for — the still as the first frame, the model's own size in the
 * canvas's orientation, a fill to the shot — and what it keeps.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-wan-"));
const jobs = join(dir, "jobs.jsonl");
const fake = join(dir, "python");
writeFileSync(fake, `#!/bin/sh
cat > ${jobs}
echo "$AVS_WAN_MODEL_DIR" > ${dir}/env
echo '{"type":"ready","loadMs":5}'
echo '{"type":"result","unitId":"video-0000","ok":true,"clipPath":"${dir}/video-0000.mp4","msPerFrame":2400.5,"peakMemoryGB":10.2}'
echo '{"type":"result","unitId":"video-0003","ok":false,"error":"melted"}'
`);
chmodSync(fake, 0o755);
const before = process.env["AVS_PYTHON"];
process.env["AVS_PYTHON"] = fake;
afterAll(() => {
  if (before === undefined) delete process.env["AVS_PYTHON"];
  else process.env["AVS_PYTHON"] = before;
});
const { default: provider } = await import("@providers/video/mlx-wan2.2-ti2v-5b.ts");

const unitOf = (unitId: string, width: number, height: number) =>
  ({ unitId, inputHash: "h", seed: 11, input: { imagePath: "/i/0.png", prompt: "a harbour, slow pan", durationMs: 6300, width, height } });
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const run = async (units: unknown[]) => {
  const out = [];
  for await (const r of provider.run(units as never, provider.params.parse({}), ctx as never)) out.push(r);
  return out;
};
const sent = () => readFileSync(jobs, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);

describe("mlx/wan2.2-ti2v-5b", () => {
  test("declares its stage, and the Apache-2.0 Wan2.2-TI2V-5B weights at the revision whose licence was read", () => {
    expect(provider.meta.stage).toBe("video");
    expect(provider.meta.id).toBe("mlx/wan2.2-ti2v-5b");
    expect(provider.weights?.(provider.params.parse({}))).toEqual(["Wan-AI/Wan2.2-TI2V-5B"]);
    expect(provider.params.parse({}).revision).toBe("921dbaf3f1674a56f47e83fb80a34bac8a8f203e");
    // The Governor's budget on this repo is 11 GB: a number above it would refuse to run at all.
    expect(provider.meta.ramGB).toBeLessThanOrEqual(11);
    expect(provider.meta.heavy).toBe(true);
  });

  test("frames must be 4n+1, as the model requires", () => {
    expect(() => provider.params.parse({ frames: 120 })).toThrow();
    expect(provider.params.parse({}).frames).toBe(121);
  });

  test("sends the still, the prompt, the seed and the model's own size in the canvas's orientation", async () => {
    await run([unitOf("video-0000", 1920, 1080), unitOf("video-0003", 1080, 1920)]);
    const [wide, tall] = sent();
    expect(wide).toMatchObject({ unitId: "video-0000", imagePath: "/i/0.png", prompt: "a harbour, slow pan", seed: 11, width: 1280, height: 704, frames: 121 });
    expect([tall!["width"], tall!["height"]]).toEqual([704, 1280]);
    expect(readFileSync(join(dir, "env"), "utf8").trim()).toContain("wan2.2-ti2v-5b");
  });

  test("asks ffmpeg to make the model's 5 s clip a seamless loop, slowed for a shot over 3 s — never backwards", async () => {
    await run([unitOf("video-0000", 1920, 1080)]);
    const [job] = sent();
    const fill = (job!["fill"] as string[]).join(" ");
    expect(String(job!["ffmpeg"])).toContain("ffmpeg");
    expect(job!["rawPath"]).toBe(join(dir, "video-0000.raw.mp4"));
    expect(fill).toContain(`-i ${join(dir, "video-0000.raw.mp4")}`);
    expect(fill).not.toContain("reverse");
    expect(fill).toContain("xfade=transition=fade");
    expect(fill).toContain("minterpolate");
    expect(fill.endsWith(join(dir, "video-0000.mp4"))).toBe(true);
  });

  test("keeps the loop, one period long (121 - 5 dropped - 12 folded, twice), and what it cost; a failed unit fails, so the chain falls back to the still", async () => {
    const [ok, bad] = await run([unitOf("video-0000", 1920, 1080), unitOf("video-0003", 1920, 1080)]);
    if (ok?.ok !== true) throw new Error(JSON.stringify(ok));
    expect(ok.out).toEqual({ clipPath: join(dir, "video-0000.mp4"), durationMs: 8667, msPerFrame: 2400.5, peakMemoryGB: 10.2 });
    expect(ok.paths).toEqual([join(dir, "video-0000.mp4")]);
    expect(bad).toEqual({ unitId: "video-0003", ok: false, error: "melted" });
  });

  test("a model that will not load fails every unit with why, rather than ending the run", async () => {
    const fatal = join(dir, "python-fatal");
    writeFileSync(fatal, `#!/bin/sh
cat > /dev/null
echo '{"type":"fatal","error":"FileNotFoundError: no converted model"}'
`);
    chmodSync(fatal, 0o755);
    process.env["AVS_PYTHON"] = fatal;
    try {
      const out = await run([unitOf("video-0000", 1920, 1080), unitOf("video-0003", 1920, 1080)]);
      expect(out.map((r) => [r.unitId, r.ok])).toEqual([["video-0000", false], ["video-0003", false]]);
      expect(out[0]?.ok === false ? out[0].error : "").toContain("no converted model");
    } finally {
      process.env["AVS_PYTHON"] = fake;
    }
  });
});
