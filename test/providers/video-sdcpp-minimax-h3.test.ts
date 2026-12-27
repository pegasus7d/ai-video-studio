import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { pcmWav } from "@shared/wav.ts";
import provider from "@providers/video/sdcpp-minimax-h3.ts";

/**
 * sdcpp/minimax-h3 (ADR 0043) against a stand-in for scripts/h3.sh, which writes a real clip of the asked size
 * and length and logs each shot. Two previews, the judge picks, the pick's seed is painted at the final size.
 */
const dir = mkdtempSync(join(tmpdir(), "h3-video-"));
const { path: ffmpeg } = await resolveFfmpeg();
const log = join(dir, "log"), h3 = join(dir, "h3.sh");
writeFileSync(h3, `#!/bin/bash
read -r W H N < "$1/size"
echo "$W $H $N $(cat "$1/seed") $(cat "$1/model") $(ls "$1" | grep -c ref-) $(head -1 "$1/prompt.txt")$([ ! -f "$1/voice.wav" ] || echo " voice $(wc -c < "$1/voice.wav" | tr -d " ")")" >> ${log}
grep -q no-gpu "$1/prompt.txt" && { echo "no T4 for us" >&2; exit 75; }
grep -q broken "$1/prompt.txt" && { echo "out of memory" >&2; exit 1; }
grep -q short "$1/prompt.txt" && N=9
[ "$(cat "$1/seed")" = 12 ] && C=red || C=blue
if [ -f "$1/voice.wav" ]; then # speaks from 3 s to 4 s; "mumbles": the first take says nothing
  S="0.2*sin(2*PI*300*t)*between(t\\\\,3\\\\,4)"
  grep -q mumbles "$1/prompt.txt" && [ "$(cat "$1/seed")" = 11 ] && S=0
  exec ${ffmpeg} -v error -y -f lavfi -i "color=$C:size=\${W}x\${H}:rate=24" -f lavfi -i "aevalsrc=$S:s=32000:d=20" -frames:v $N -shortest -pix_fmt yuv420p "$2"
fi
exec ${ffmpeg} -v error -y -f lavfi -i "color=$C:size=\${W}x\${H}:rate=24" -f lavfi -i "sine=d=20" -frames:v $N -shortest -pix_fmt yuv420p "$2"
`);
chmodSync(h3, 0o755);
const ref = join(dir, "ref.jpg");
await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=64x36", "-frames:v", "1", ref]);
const saved = [process.env["AVS_H3"], process.env["AVS_H3_CACHE"]] as const;
beforeEach(() => {
  process.env["AVS_H3"] = h3; process.env["AVS_H3_CACHE"] = join(dir, "cache");
  rmSync(log, { force: true }); rmSync(join(dir, "cache"), { recursive: true, force: true }); looked.length = 0;
});
afterAll(() => { for (const [i, k] of ["AVS_H3", "AVS_H3_CACHE"].entries()) { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; } });

const looked: Array<{ path: string; at: string; prompt: string }> = [];
/** Finds fault with the first take only. */
const judge = { meta: { id: "ollama/qwen3-vl" }, isAvailable: async () => ({ ok: true }), params: { parse: () => ({}) },
  async *run([u]: Array<{ unitId: string; input: { path: string; at: string; prompt: string } }>) {
    looked.push(u!.input);
    yield { unitId: u!.unitId, ok: true, out: { seen: "", problems: u!.unitId.includes("take1") ? ["another girl"] : [] } };
  } };
const notes: string[] = [];
const run = async (params: object = {}, input: object = {}, judges: unknown[] = [judge], units = 1) => {
  notes.length = 0;
  const ctx = { workDir: dir, artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, "video", `${u}.${ext}`), report: (_u: string, m: string) => notes.push(m), recordLlm: () => {},
    providersFor: () => judges, paramsFor: () => ({}), signal: new AbortController().signal, request: { topic: "the jump" } } as never;
  const unit = (i: number) => ({ unitId: `video-000${i}`, inputHash: "h", seed: 11, input: { imagePath: ref, prompt: "the prompt", about: "the girl jumps", refs: [ref, ref], durationMs: 5000, width: 1080, height: 1920, ...input } });
  const out = [];
  for await (const r of provider.run(Array.from({ length: units }, (_, i) => unit(i)) as never, provider.params.parse(params), ctx)) out.push(r);
  return out;
};
const painted = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);

describe("sdcpp/minimax-h3", () => {
  test("two previews, the judge's pick at the final size, all by the full model", async () => {
    const [r] = await run();
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    expect(painted()).toEqual(["352 608 124 11 turbo 2 the prompt", "352 608 124 12 turbo 2 the prompt", "480 832 124 12 turbo 2 the prompt"]);
    expect(looked.map((l) => l.at)).toEqual(["first", "last", "first", "last"]);
    expect(looked[0]!.prompt).toBe("the girl jumps");
    expect(r.out).toMatchObject({ frames: 124, durationMs: 5166 }); // rounded down: the shot must not start late and lose a frame
    expect(existsSync(r.out.clipPath)).toBe(true);
  }, 30_000);
  test("quality: preview stops at the pick; the same shot again paints only the final", async () => {
    await run({ quality: "preview" });
    expect(painted()).toHaveLength(2);
    await run();
    expect(painted()).toHaveLength(3);
  }, 30_000);
  test("one take, or nobody to look: no preview is paid for", async () => {
    await run({ takes: 1 });
    await run({ model: "flash" }, {}, []);
    expect(painted()).toEqual(["480 832 124 11 turbo 2 the prompt", "480 832 124 11 flash 2 the prompt"]);
  }, 30_000);
  test("a landscape film is painted on its side", async () => {
    await run({ takes: 1 }, { width: 1920, height: 1080 });
    expect(painted()[0]).toStartWith("832 480 ");
  }, 30_000);
  test("no GPU: said once, and the other shots do not ask again", async () => {
    const out = await run({ takes: 1 }, { prompt: "no-gpu" }, [judge], 2);
    expect(out.map((r) => r.ok)).toEqual([false, false]);
    expect(JSON.stringify(out[1])).toContain("no T4 for us");
    expect(painted()).toHaveLength(1);
  }, 30_000);
  test("a failed shot says why and the next is still painted; a clip of another length is a failure", async () => {
    const out = await run({ takes: 1 }, { prompt: "broken" }, [judge], 2);
    expect(JSON.stringify(out[0])).toContain("out of memory");
    expect(painted()).toHaveLength(2);
    expect(JSON.stringify(await run({ takes: 1 }, { prompt: "short" }))).toContain("9 frames");
  }, 30_000);
  test("a shot with no pictures is another provider's", async () => {
    expect((await run({}, { refs: undefined }))[0]).toMatchObject({ ok: false, declined: true });
    expect(painted()).toEqual([]);
  });
  describe("a shot in which somebody speaks (ADR 0044)", () => {
    const voicePath = join(dir, "voice.wav");
    /** A recording that says something for that long. */
    const record = (seconds: number) => writeFileSync(voicePath, pcmWav(Float32Array.from({ length: seconds * 8000 }, (_, i) => 0.3 * Math.sin(i / 2)), 8000));
    record(1);
    test("the recording goes with the shot, and the clip is cut to where the line is heard", async () => {
      const [r] = await run({ takes: 1 }, { voicePath });
      if (r?.ok !== true) throw new Error(JSON.stringify(r));
      expect(painted()).toEqual(["480 832 124 11 turbo 2 the prompt voice 16044"]);
      expect(r.out.frames).toBeGreaterThanOrEqual(38);
      expect(r.out.frames).toBeLessThanOrEqual(41); // 1 s of line and 0.3 s each side
      expect(r.out.durationMs).toBe(Math.floor((r.out.frames! * 1000) / 24));
      expect(Math.abs(r.out.speech!.startMs - 300)).toBeLessThan(70);
      expect(notes.join(" ")).not.toContain("its own voice");
      record(3); // H3 said it in 1 s: our voice would go on over a closed mouth
      await run({ takes: 1 }, { voicePath });
      expect(painted()).toHaveLength(2); // another voice is another painting
      expect(notes.join(" ")).toContain("so its own voice is heard: look at this shot");
    }, 30_000);
    test("a take in which nobody is heard loses to one that speaks, and alone it is a failure", async () => {
      const quiet = { ...judge, async *run([u]: Array<{ unitId: string }>) { yield { unitId: u!.unitId, ok: true, out: { seen: "", problems: [] } }; } };
      const [r] = await run({}, { voicePath, prompt: "mumbles" }, [quiet]);
      expect(r).toMatchObject({ ok: true });
      expect(painted().at(-1)).toStartWith("480 832 124 12 ");
      const [alone] = await run({ takes: 1 }, { voicePath, prompt: "mumbles" });
      expect(JSON.stringify(alone)).toContain("nobody is heard speaking");
    }, 30_000);
  });
});
