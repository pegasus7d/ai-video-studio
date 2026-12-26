import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * sdcpp/wan2.2-ti2v-5b-q4 (ADR 0027, amended): the same image-to-video as the mlx
 * provider, from pre-quantized GGUF weights through stable-diffusion.cpp's `sd-cli`.
 * A fake `sd-cli` records its argv and writes a real 2 s clip, so no model loads: what
 * is tested is what the provider asks for, that the clip is filled to the shot exactly,
 * and that a missing binary, a missing weight or a failed clip leaves the still.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-sdcpp-"));
const weights = join(dir, "gguf");
const FILES = ["Wan2.2-TI2V-5B-Q4_K_M.gguf", "taew2_2.safetensors", "umt5/umt5-xxl-encoder-Q4_K_M.gguf"];
for (const f of FILES) {
  mkdirSync(join(weights, f, ".."), { recursive: true });
  writeFileSync(join(weights, f), "x");
}
const { path: ffmpeg } = await resolveFfmpeg();
const argvFile = join(dir, "argv");
const bin = join(dir, "sd-cli");
// Writes the model's clip: 49 frames at 24 fps, wherever `-o` points. Grey, since testsrc's
// scrolling hues are a colour drift; recolour-me turns the hue on purpose.
writeFileSync(bin, `#!/bin/sh
printf '%s\\n' "$@" >> ${argvFile}
echo "--" >> ${argvFile}
case "$*" in *fail-me*) echo "ggml_metal: out of memory" >&2; exit 1;; esac
src=testsrc=size=64x36:rate=24; vf=hue=s=0
case "$*" in *still-me*) src=color=c=gray:size=64x36:rate=24;; *morph-me*) vf=fade=t=in:st=0:n=49;; *recolour-me*) vf=hue=H=2*t;; esac
while [ "$#" -gt 0 ]; do [ "$1" = "-o" ] && out="$2"; shift; done
exec ${ffmpeg} -hide_banner -loglevel error -y -f lavfi -i "$src" -vf "$vf" -frames:v 49 "$out"
`);
chmodSync(bin, 0o755);
// The still: a real picture, since the clip's colour is matched to it.
const still = join(dir, "still.png");
await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=64x36", "-frames:v", "1", still]);

const saved = { bin: process.env["AVS_SDCPP_BIN"], dir: process.env["AVS_WAN_GGUF_DIR"] };
process.env["AVS_SDCPP_BIN"] = bin;
process.env["AVS_WAN_GGUF_DIR"] = weights;
afterAll(() => {
  for (const [k, v] of [["AVS_SDCPP_BIN", saved.bin], ["AVS_WAN_GGUF_DIR", saved.dir]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});
const { default: provider } = await import("@providers/video/sdcpp-wan2.2-ti2v-5b-q4.ts");

const unitOf = (unitId: string, width: number, height: number, prompt = "a harbour, slow pan", durationMs = 6300) =>
  ({ unitId, inputHash: "h", seed: 11, input: { imagePath: still, prompt, durationMs, width, height } });
const notes: string[] = [];
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: (_s: string, m: string) => notes.push(m), signal: new AbortController().signal };
const run = async (units: unknown[]) => {
  rmSync(argvFile, { force: true });
  const out = [];
  for await (const r of provider.run(units as never, provider.params.parse({}), ctx as never)) out.push(r);
  return out;
};
/** One argv per call, as flag -> value. */
const calls = () => readFileSync(argvFile, "utf8").split("--\n").filter(Boolean).map((c) => {
  const a = c.trim().split("\n");
  return { has: (f: string) => a.includes(f), get: (f: string) => a[a.indexOf(f) + 1] };
});
const durationS = async (path: string) => {
  const r = await runCommand(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]);
  return Number(r.stdout.trim());
};

describe("sdcpp/wan2.2-ti2v-5b-q4", () => {
  test("is a heavy video provider that declares no HF repo to fetch — the GGUF files are placed by hand", () => {
    expect(provider.meta.stage).toBe("video");
    expect(provider.meta.id).toBe("sdcpp/wan2.2-ti2v-5b-q4");
    expect(provider.meta.backend).toBe("sdcpp");
    expect(provider.meta.heavy).toBe(true);
    expect(provider.weights).toBeUndefined();
  });

  test("is version 2.5 (new objects are refused in the negative prompt) and leases 6 GB: the measured 5.0 GB peak at 480p with the tiny decoder, plus headroom", () => {
    expect(provider.meta.version).toBe("2.5.0");
    expect(provider.meta.ramGB).toBe(6);
  });

  test("available only with the binary and all three weight files, and says which is missing", async () => {
    expect(await provider.isAvailable()).toEqual({ ok: true });
    process.env["AVS_SDCPP_BIN"] = join(dir, "no-such-sd-cli");
    try {
      const r = await provider.isAvailable();
      expect(r.ok).toBe(false);
      expect(r.ok === false ? r.reason : "").toContain("no-such-sd-cli");
      expect(r.ok === false ? r.reason : "").toContain("scripts/build-sdcpp.sh");
    } finally {
      process.env["AVS_SDCPP_BIN"] = bin;
    }
    rmSync(join(weights, FILES[2]!));
    try {
      const r = await provider.isAvailable();
      expect(r.ok === false ? r.reason : "").toContain("umt5-xxl-encoder-Q4_K_M.gguf");
    } finally {
      writeFileSync(join(weights, FILES[2]!), "x");
    }
    rmSync(join(weights, FILES[0]!));
    rmSync(join(weights, FILES[1]!));
    try {
      const r = await provider.isAvailable();
      const reason = r.ok === false ? r.reason : "";
      expect(reason).toContain("Wan2.2-TI2V-5B-Q4_K_M.gguf");
      expect(reason).toContain("taew2_2.safetensors");
      expect(reason).toContain("scripts/fetch-wan-gguf.sh");
    } finally {
      for (const f of FILES.slice(0, 2)) writeFileSync(join(weights, f), "x");
    }
  });

  test("asks sd-cli for image-to-video from the still, with the GGUF model, encoder and tiny decoder, at 480p in the canvas's orientation", async () => {
    await run([unitOf("video-0000", 1920, 1080), unitOf("video-0003", 1080, 1920)]);
    const [wide, tall] = calls();
    expect(wide!.get("-M")).toBe("vid_gen");
    expect(wide!.get("--diffusion-model")).toBe(join(weights, FILES[0]!));
    expect(wide!.get("--tae")).toBe(join(weights, FILES[1]!));
    expect(wide!.has("--vae")).toBe(false);
    expect(wide!.get("--t5xxl")).toBe(join(weights, FILES[2]!));
    expect(wide!.get("-i")).toBe(still);
    expect(wide!.get("-p")).toBe("a harbour, slow pan");
    // What must NOT appear goes here, never in -p (inference audit, B3).
    expect(wide!.get("-n")).toContain("画面中出现新物体");
    expect(wide!.get("--seed")).toBe("11");
    expect([wide!.get("-W"), wide!.get("-H"), wide!.get("--video-frames"), wide!.get("--fps")]).toEqual(["832", "480", "49", "24"]);
    expect([tall!.get("-W"), tall!.get("-H")]).toEqual(["480", "832"]);
  });

  test("uses the owner-approved speed settings: 10 euler steps, CFG 6 for 4 then 1, easycache, flash attention auto", async () => {
    await run([unitOf("video-0000", 1080, 1920)]);
    const [c] = calls();
    expect(c!.get("--sampling-method")).toBe("euler");
    expect(c!.get("--steps")).toBe("10");
    expect(c!.get("--flow-shift")).toBe("3");
    expect(c!.get("--cfg-scale")).toBe("6");
    expect(c!.get("--extra-sample-args")).toBe("guidance_schedule=6x4+1x6");
    expect(c!.get("--cache-mode")).toBe("easycache");
    expect(c!.get("--flash-attn")).toBe("auto");
  });

  test("makes the model's clip a seamless loop, slowed 2x for a shot over 3 s: 49 frames loop as 66", async () => {
    const [ok] = await run([unitOf("video-0000", 1920, 1080)]);
    if (ok?.ok !== true) throw new Error(JSON.stringify(ok));
    const clip = join(dir, "video-0000.mp4");
    // One period: 49 - 5 dropped - 11 folded by the seam, twice as many slowed, at 24 fps. Compose loops it across the shot.
    expect(ok.out).toMatchObject({ clipPath: clip, durationMs: 2750 });
    expect(ok.out.msPerFrame).toBeGreaterThan(0);
    expect(ok.paths).toEqual([clip]);
    expect(await durationS(clip)).toBeCloseTo(2.75, 1);
  });

  test("a short shot gets the loop at speed: 33 frames", async () => {
    const [ok] = await run([unitOf("video-0004", 1920, 1080, "a harbour", 2500)]);
    if (ok?.ok !== true) throw new Error(JSON.stringify(ok));
    expect(ok.out.durationMs).toBe(1375);
  });

  test("a clip where almost nothing moved is passed on: the shot keeps its still and camera move", async () => {
    const [r] = await run([unitOf("video-0005", 1920, 1080, "still-me")]);
    expect(r).toMatchObject({ unitId: "video-0005", ok: false, declined: true });
    expect(notes.at(-1)).toBe("video-0005: almost nothing moved (0 %) — still + camera move");
  });

  test("a clip that turned into another picture is passed on too", async () => {
    const [r] = await run([unitOf("video-0006", 1920, 1080, "morph-me")]);
    expect(r).toMatchObject({ unitId: "video-0006", ok: false, declined: true });
    expect(notes.at(-1)).toBe("video-0006: the picture changed — still + camera move");
  });

  test("a clip whose colour turned is passed on: a lava going orange -> purple", async () => {
    const [r] = await run([unitOf("video-0007", 1920, 1080, "recolour-me")]);
    expect(r).toMatchObject({ unitId: "video-0007", ok: false, declined: true });
    expect(notes.at(-1)).toBe("video-0007: the colour changed — still + camera move");
  });

  test("a clip is at most 73 frames (3 s): 97 cost 1212 s and broke the picture (i2v #7)", () => {
    expect(provider.params.safeParse({ frames: 73 }).success).toBe(true);
    expect(provider.params.safeParse({ frames: 97 }).success).toBe(false);
  });

  test("a failed clip fails its unit with sd-cli's own words, and the next still gets its try", async () => {
    const [bad, good] = await run([unitOf("video-0001", 1920, 1080, "fail-me"), unitOf("video-0002", 1920, 1080)]);
    expect(bad).toMatchObject({ unitId: "video-0001", ok: false });
    expect(bad?.ok === false ? bad.error : "").toContain("out of memory");
    expect(good?.ok).toBe(true);
  });

  test("a plate whose 3D subject failed is not animated: an empty place is not worth ~7 min (ADR 0033)", async () => {
    const u = unitOf("video-0009", 1080, 1920);
    const [r] = await run([{ ...u, input: { ...u.input, subject: { asset: "bird" } } }]);
    expect(r).toMatchObject({ ok: false, declined: true });
  });
});
