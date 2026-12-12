import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pcmWav } from "@shared/wav.ts";

/**
 * mlx/liveportrait (ADR 0026): one talking clip per beat from the presenter's portrait
 * and the narration's own mouth track. A fake sidecar records the jobs and answers
 * them, so no model loads: what is tested is what the provider asks for and keeps.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-lp-"));
const jobs = join(dir, "jobs.jsonl");
const fake = join(dir, "python");
writeFileSync(fake, `#!/bin/sh
cat > ${jobs}
echo "$AVS_LP_REPO@$AVS_LP_REVISION" > ${dir}/env
echo '{"type":"ready","loadMs":311}'
echo '{"type":"result","unitId":"lipsync-0000","ok":true,"clipPath":"${dir}/c.mp4","stillPath":"${dir}/s.png","frames":25,"msPerFrame":140.5,"peakMemoryGB":1.9}'
`);
chmodSync(fake, 0o755);
const before = process.env["AVS_PYTHON"];
process.env["AVS_PYTHON"] = fake;
afterAll(() => {
  if (before === undefined) delete process.env["AVS_PYTHON"];
  else process.env["AVS_PYTHON"] = before;
});
const { default: provider } = await import("@providers/lipsync/mlx-liveportrait.ts");

const chars = join(dir, "characters");
mkdirSync(join(chars, "host", "sheet"), { recursive: true });
writeFileSync(join(chars, "host", "rig.yaml"), "kind: portrait\nprompt: a presenter\nseed: 1\nposes: {}\n");
writeFileSync(join(chars, "host", "sheet", "front.png"), "png");

const rate = 24_000;
const pcm = new Float32Array(rate);
for (let i = rate * 0.4; i < rate * 0.6; i++) pcm[i] = 0.5 * Math.sin((2 * Math.PI * 140 * i) / rate);
const audioPath = join(dir, "n.wav");
writeFileSync(audioPath, pcmWav(pcm, rate));
const units = [{ unitId: "lipsync-0000", inputHash: "h", seed: 5, input: { audioPath, fps: 25, words: [{ startMs: 400, endMs: 600 }] } }];
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const run = async (params: Record<string, unknown>) => {
  const out = [];
  for await (const r of provider.run(units as never, provider.params.parse(params), ctx as never)) out.push(r);
  return out;
};

describe("mlx/liveportrait", () => {
  test("declares the stage its directory implies, and loads only the MIT LivePortrait-MLX weights", () => {
    expect(provider.meta.stage).toBe("lipsync");
    expect(provider.meta.id).toBe("mlx/liveportrait");
    expect(provider.weights?.(provider.params.parse({}))).toEqual(["vanch007/LivePortrait-MLX"]);
  });

  test("no sheet yet: the unit fails and says how to make one, so the chain falls back", async () => {
    const [r] = await run({ character: "nobody-here", charactersDir: chars });
    expect(r?.ok).toBe(false);
    if (r?.ok === false) expect(r.error).toContain("avs character sheet nobody-here");
  });

  test("sends the portrait, the ffmpeg to encode with and one drive value a frame", async () => {
    const [r] = await run({ character: "host", charactersDir: chars });
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    const sent = JSON.parse(readFileSync(jobs, "utf8").trim()) as Record<string, unknown> & { drive: Record<string, number[]> };
    expect(sent["portraitPath"]).toBe(join(chars, "host", "sheet", "front.png"));
    expect(sent["fps"]).toBe(25);
    expect(String(sent["ffmpeg"])).toContain("ffmpeg");
    // The weights load at the revision whose LICENSE was read, not whatever main is today.
    expect(readFileSync(join(dir, "env"), "utf8").trim()).toBe("vanch007/LivePortrait-MLX@5bf3b818aef30ba62b2a22e7da7a18f288e93573");
    // 1 s of narration at 25 fps; the mouth opens only inside the spoken word.
    expect(sent.drive["lip"]).toHaveLength(25);
    expect(sent.drive["lip"]![5]).toBe(0);
    expect(Math.max(...sent.drive["lip"]!.slice(10, 16))).toBeGreaterThan(0);
  });

  test("keeps the clip, the still beside it and the mouth track, and the timing it measured", async () => {
    const [r] = await run({ character: "host", charactersDir: chars });
    if (r?.ok !== true) throw new Error("expected ok");
    expect(r.out.characterId).toBe("host");
    expect(r.out.clipPath).toBe(join(dir, "c.mp4"));
    expect(r.out.stillPath).toBe(join(dir, "s.png"));
    expect(r.out.mouth[0]).toEqual([0, 0]);
    expect(r.out.msPerFrame).toBe(140.5);
    expect(r.paths).toEqual([join(dir, "c.mp4"), join(dir, "s.png")]);
  });
});
