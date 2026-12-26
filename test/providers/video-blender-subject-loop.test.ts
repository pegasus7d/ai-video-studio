import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { blenderBin } from "@shared/subject-library.ts";

/**
 * blender/subject-loop (ADR 0033). A fake Blender writes real frames, so what is tested is
 * what is asked, what is reused and what is passed on; the last test runs the real one.
 */
const REAL = blenderBin();
const dir = mkdtempSync(join(tmpdir(), "avs-blender-"));
const { path: ffmpeg } = await resolveFfmpeg();
const calls = join(dir, "calls");
const fake = join(dir, "blender");
// The last argument is the job file; 'boom' in the asset's path fails as Blender would.
writeFileSync(fake, `#!/bin/sh
for a in "$@"; do job="$a"; done
echo x >> ${calls}
case "$(cat "$job")" in *boom*) echo "Error: no action named Fly" >&2; exit 1;; esac
out=$(sed -n 's/.*"outDir":"\\([^"]*\\)".*/\\1/p' "$job")
exec ${ffmpeg} -hide_banner -loglevel error -y -f lavfi -i "color=c=red:size=64x64:rate=30,format=rgba" -frames:v 8 -start_number 0 "$out/%04d.png"
`);
chmodSync(fake, 0o755);
const clip = { action: "Fly", frames: 6, loopable: true };
writeFileSync(join(dir, "assets.yaml"), JSON.stringify({ assets: [
  { id: "bird", file: "bird.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["bird"], clips: { fly: clip } },
  { id: "broken", file: "boom.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["dodo"], clips: { fly: clip } },
] }));
for (const f of ["bird.glb", "boom.glb"]) writeFileSync(join(dir, f), f);
const still = join(dir, "still.png");
await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:size=90x160", "-frames:v", "1", still]);

const KEYS = ["AVS_BLENDER_BIN", "AVS_BLENDER_DIR", "AVS_BLENDER_CACHE", "AVS_BLENDER_ASSETS"] as const;
const saved = KEYS.map((k) => process.env[k]);
const env = (bin: string, lib: string) => {
  process.env["AVS_BLENDER_BIN"] = bin; process.env["AVS_BLENDER_DIR"] = lib; process.env["AVS_BLENDER_CACHE"] = join(dir, "cache");
  delete process.env["AVS_BLENDER_ASSETS"];
};
beforeEach(() => { env(fake, dir); rmSync(calls, { force: true }); });
afterAll(() => {
  KEYS.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
  rmSync(dir, { recursive: true, force: true });
});
const { default: provider } = await import("@providers/video/blender-subject-loop.ts");

const pick = { asset: "bird", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" };
const unitOf = (unitId: string, subject?: object, size = [180, 320]) =>
  ({ unitId, inputHash: "h", seed: 1, input: { imagePath: still, prompt: "p", durationMs: 2000, width: size[0], height: size[1], ...(subject === undefined ? {} : { subject }) } });
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const run = async (units: unknown[], params: object = {}) => {
  const out = [];
  for await (const r of provider.run(units as never, provider.params.parse(params), ctx as never)) out.push(r);
  return out;
};
const spawned = () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").length : 0);
/** One pixel of a clip's first frame. */
const pixel = async (path: string, x: number, y: number) => {
  const raw = join(dir, "px.rgb");
  await runCommand(ffmpeg, ["-v", "error", "-y", "-i", path, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y},format=rgb24`, "-f", "rawvideo", raw]);
  return [...readFileSync(raw).subarray(0, 3)];
};

describe("blender/subject-loop", () => {
  test("is a heavy video provider on its own backend", () => {
    expect(provider.meta).toMatchObject({ stage: "video", id: "blender/subject-loop", backend: "blender", heavy: true, ramGB: 3 });
  });

  test("says what is missing", async () => {
    expect(await provider.isAvailable()).toEqual({ ok: true });
    env(join(dir, "gone"), dir);
    const r = await provider.isAvailable();
    expect(r.ok === false && r.reason).toContain("gone");
  });

  test("a shot with no subject is passed on, and Blender is never started", async () => {
    const [r] = await run([unitOf("video-0000")]);
    expect(r).toMatchObject({ unitId: "video-0000", ok: false, declined: true });
    expect(spawned()).toBe(0);
  });

  test("the subject is drawn over the plate, as a clip of whole loops", async () => {
    const [r] = await run([unitOf("video-0001", pick)]);
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.out.durationMs).toBe(3200); // 12 loops of 8 frames at 30 fps: the first whole number past 3 s
    const [red, , blue] = await pixel(r.out.clipPath, 90, 160);
    expect(red).toBeGreaterThan(200);
    expect(blue).toBeLessThan(60);
    expect((await pixel(r.out.clipPath, 4, 4))[2]).toBeGreaterThan(200);
  });

  test("the same loop is rendered once: a second shot, placed elsewhere, reuses its frames", async () => {
    rmSync(join(dir, "cache"), { recursive: true, force: true });
    const out = await run([unitOf("video-0002", pick), unitOf("video-0003", { ...pick, placement: "left", scale: 0.3, travel: "rise" })]);
    expect(out.every((r) => r.ok)).toBe(true);
    expect(spawned()).toBe(1);
    expect(out[0]?.ok === true && out[0].out.msPerFrame).toBeGreaterThan(0);
    // Reused frames cost nothing, and a cost that was not paid is not recorded.
    expect(out[1]?.ok === true && out[1].out.msPerFrame).toBeUndefined();
  });

  test("a failed render fails its unit in Blender's words, caches nothing, and the next shot still gets its try", async () => {
    const [bad, good] = await run([unitOf("video-0004", { ...pick, asset: "broken" }), unitOf("video-0005", pick)]);
    expect(bad).toMatchObject({ ok: false });
    expect(bad?.ok === false && bad.error).toContain("no action named Fly");
    expect(good?.ok).toBe(true);
    await run([unitOf("video-0006", { ...pick, asset: "broken" })]);
    expect(spawned()).toBeGreaterThanOrEqual(2);
  });

  test("an asset the library no longer has is passed on, not a crash", async () => {
    const [r] = await run([unitOf("video-0007", { ...pick, asset: "gone" })]);
    expect(r).toMatchObject({ ok: false, declined: true });
  });

  // Seconds, not minutes: a 128 px loop of the built-in bird.
  test.skipIf(REAL === undefined)(`the real Blender draws the built-in bird, moving, on a transparent film${REAL === undefined ? " (skipped: no Blender; set AVS_BLENDER_BIN)" : ""}`, async () => {
    const lib3d = join(dir, "builtin");
    mkdirSync(lib3d);
    writeFileSync(join(lib3d, "assets.yaml"), JSON.stringify({ assets: [{ id: "test-bird", file: "builtin:bird", licence: "own", tags: ["bird"], clips: { fly: { action: "Flap", frames: 24, loopable: true } } }] }));
    env(REAL!, lib3d);
    process.env["AVS_BLENDER_CACHE"] = join(dir, "real-cache");
    const [r] = await run([unitOf("video-0008", { ...pick, asset: "test-bird", scale: 0.8 })], { size: 128 });
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    const raw = join(dir, "real.rgb");
    await runCommand(ffmpeg, ["-v", "error", "-y", "-i", r.out.clipPath, "-vf", "scale=64:64,format=rgb24", "-f", "rawvideo", raw]);
    const { movingArea } = await import("@shared/cinemagraph.ts");
    const bytes = new Uint8Array(readFileSync(raw));
    const size = 64 * 64 * 3;
    const frames = Array.from({ length: bytes.length / size }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
    expect(movingArea(frames)).toBeGreaterThan(0.02);
    // The film is transparent: a corner is still the plate's blue.
    expect((await pixel(r.out.clipPath, 4, 4))[2]).toBeGreaterThan(200);
  }, 120_000);
});
