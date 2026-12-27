import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { writtenIn } from "@shared/clip-measure.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-written-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("words burned into a clip's picture are read; a plain clip has none", async () => {
  const { path } = await resolveFfmpeg();
  writeFileSync(join(dir, "s.srt"), "1\n00:00:00,000 --> 00:00:03,000\nlanding softly tonight\n");
  const make = (name: string, vf: string[]) => runOrThrow(path, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x406080:s=540x960:r=24:d=3", ...vf, "-pix_fmt", "yuv420p", join(dir, name)], { cwd: dir } as never);
  await Promise.all([make("plain.mp4", []), make("written.mp4", ["-vf", `subtitles=${join(dir, "s.srt")}:force_style='Fontsize=22'`])]);
  expect(await writtenIn(path, join(dir, "written.mp4"), 3000)).toEqual(expect.arrayContaining(["landing", "softly", "tonight"]));
  expect(await writtenIn(path, join(dir, "plain.mp4"), 3000)).toEqual([]);
}, 60_000);
