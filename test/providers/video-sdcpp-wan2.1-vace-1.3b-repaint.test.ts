import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { loadKit } from "@shared/world-kit.ts";

/**
 * The repaint (ADR 0039): Blender's depth of a kit shot, painted over by VACE in windows.
 * Fakes stand in for both programs and write real frames, so what is tested is what each is
 * asked, how the windows are joined, and what is passed on.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-repaint-"));
const { path: ffmpeg } = await resolveFfmpeg();
const [asked, blends] = [join(dir, "asked"), join(dir, "blends")];
const script = (name: string, body: string) => { const p = join(dir, name); writeFileSync(p, `#!/bin/sh\n${body}`); chmodSync(p, 0o755); return p; };
const blender = script("blender", `for a in "$@"; do job="$a"; done
echo x >> ${blends}
out=$(sed -n 's/.*"outDir":"\\([^"]*\\)".*/\\1/p' "$job"); n=$(sed -n 's/.*"count":\\([0-9]*\\).*/\\1/p' "$job")
mkdir -p "$out/depth"
exec ${ffmpeg} -v error -y -f lavfi -i color=c=gray:size=24x42 -frames:v "$n" -start_number 0 "$out/depth/%04d.png"
`);
// The first window is red, a window that carries a frame is blue.
const sd = script("sd-cli", `printf '%s\\n' "$@" >> ${asked}; echo "--" >> ${asked}
c=red
for a in "$@"; do case "$a" in frames=*) n="\${a#frames=}";; output_path=*) out="\${a#output_path=}";; keep=true) c=blue;; prompt=*boom*) echo "ggml_metal: out of memory" >&2; exit 1;; esac; done
exec ${ffmpeg} -v error -y -f lavfi -i "color=c=$c:size=384x672:rate=16" -frames:v "$n" "$out"
`);
const touch = (p: string) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, "x"); };
const VACE = ["wan2.1_vace_1.3B_fp16.safetensors", "taew2_1.safetensors", "loras/self_forcing_dmd_1_3B_r32.safetensors"];
for (const f of VACE) touch(join(dir, "vace", f));
touch(join(dir, "wan/umt5/umt5-xxl-encoder-Q4_K_M.gguf"));
for (const f of loadKit().files) touch(join(dir, "assets", f));
const still = join(dir, "still.png");
await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=green:size=90x160", "-frames:v", "1", still]);

const ENV = { AVS_BLENDER_BIN: blender, AVS_SDCPP_BIN: sd, AVS_VACE_DIR: join(dir, "vace"), AVS_WAN_GGUF_DIR: join(dir, "wan"), AVS_BLENDER_ASSETS: join(dir, "assets"), AVS_BLENDER_CACHE: join(dir, "cache") };
const saved = Object.keys(ENV).map((k) => [k, process.env[k]] as const);
beforeEach(() => { Object.assign(process.env, ENV); rmSync(asked, { force: true }); rmSync(blends, { force: true }); });
afterAll(() => {
  for (const [k, v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(dir, { recursive: true, force: true });
});
const { default: provider } = await import("@providers/video/sdcpp-wan2.1-vace-1.3b-repaint.ts");

const unitOf = (unitId: string, over: object = {}) => ({ unitId, inputHash: "h", seed: 5,
  input: { imagePath: still, prompt: "an eagle, it looks down", durationMs: 6000, width: 180, height: 320, world: "rest", ...over } });
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: () => {}, signal: new AbortController().signal };
const run = async (units: unknown[], params: object = {}) => {
  const out = [];
  for await (const r of provider.run(units as never, provider.params.parse(params), ctx as never)) out.push(r);
  return out;
};
const calls = () => (existsSync(asked) ? readFileSync(asked, "utf8").split("--\n").filter((c) => c.includes("output_path=")) : [])
  .map((c) => (name: string) => c.split("\n").find((l) => l.startsWith(`${name}=`))?.slice(name.length + 1));
const probe = async (path: string, what: string) =>
  (await runCommand(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", what, "-of", "csv=p=0", path])).stdout.trim();
const colourAt = async (path: string, frame: number) => {
  const raw = join(dir, "px.rgb");
  await runCommand(ffmpeg, ["-v", "error", "-y", "-i", path, "-vf", `select=eq(n\\,${frame}),crop=2:2:90:160,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", raw]);
  const [r, , b] = readFileSync(raw);
  return r! > b! ? "red" : "blue";
};

describe("sdcpp/wan2.1-vace-1.3b-repaint", () => {
  test("names every missing piece and what fetches it", async () => {
    expect(await provider.isAvailable()).toEqual({ ok: true });
    process.env["AVS_VACE_DIR"] = join(dir, "gone");
    process.env["AVS_BLENDER_BIN"] = join(dir, "no-blender");
    const r = await provider.isAvailable();
    const reason = r.ok ? "" : r.reason;
    for (const s of [...VACE, "scripts/fetch-vace.sh", "no-blender"]) expect(reason).toContain(s);
  });

  test("a shot that is not from the kit is passed on, and nothing is started", async () => {
    const out = await run([unitOf("video-0000", { world: undefined }), unitOf("video-0001", { world: "no-such-shot" })]);
    for (const r of out) expect(r).toMatchObject({ ok: false, declined: true });
    expect([existsSync(asked), existsSync(blends)]).toEqual([false, false]);
  });

  test("one window: the still as the reference, the few-step settings, 384x672 standing and 672x384 lying", async () => {
    await run([unitOf("video-0002"), unitOf("video-0003", { width: 320, height: 180 })], { maxFrames: 33 });
    const [tall, wide] = calls();
    expect(["reference_path", "prompt", "seed", "width", "height", "first", "frames", "steps", "fps", "keep"].map((k) => tall!(k)))
      .toEqual([still, "an eagle, it looks down", "5", "384", "672", "0", "33", "4", "16", "false"]);
    expect(tall!("lora_path")).toEndWith(VACE[2]!);
    expect([wide!("width"), wide!("height")]).toEqual(["672", "384"]);
  });

  test("a longer shot is painted in windows; each later one starts on the last frame of the one before, shown once", async () => {
    const [r] = await run([unitOf("video-0004")]);
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    const [a, b] = calls();
    expect([b!("first"), b!("frames"), b!("keep")]).toEqual(["32", "33", "true"]);
    expect(a!("depth_dir")).toBe(b!("depth_dir")!);
    // What was carried is a picture of the first window.
    expect(await colourAt(b!("carried_path")!, 0)).toBe("red");
    expect([await colourAt(r.out.clipPath, 32), await colourAt(r.out.clipPath, 33)]).toEqual(["red", "blue"]);
  });

  test("the clip fills the film's canvas and lasts the shot, holding its last frame, so compose never replays it", async () => {
    const [r] = await run([unitOf("video-0005")]);
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    expect(r.out.durationMs).toBe(6000);
    expect(await probe(r.out.clipPath, "stream=width,height,nb_read_frames")).toBe("180,320,96");
    expect(r.out.msPerFrame).toBeGreaterThan(0);
  });

  test("the decoder is never tiled in time: it remembers from frame to frame, and contrast flashed at each new tile", () => {
    const decode = /vae_decode\(.*/u.exec(readFileSync("sidecars/vace_window.dgl", "utf8"))?.[0];
    expect(decode).toContain("tile_size_w");
    expect(decode).not.toContain("temporal_tiling");
  });

  test("Blender draws a shot once: painting it again reuses the depth", async () => {
    rmSync(join(dir, "cache"), { recursive: true, force: true });
    await run([unitOf("video-0006"), unitOf("video-0007", { prompt: "the same, at dusk" })]);
    expect(readFileSync(blends, "utf8").trim().split("\n").length).toBe(1);
  });

  test("a failed window fails its shot in sd-cli's words and the next shot still gets its try", async () => {
    const [bad, good] = await run([unitOf("video-0008", { prompt: "boom" }), unitOf("video-0009")], { maxFrames: 33 });
    expect(bad?.ok === false && bad.error).toContain("out of memory");
    expect(good?.ok).toBe(true);
  });
});
