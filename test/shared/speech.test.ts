import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { cutToSpeech, framesAround, speechSpan, wordsOver } from "@shared/speech.ts";

/** Where a line is spoken in an H3 shot's own sound, and the cut around it (ADR 0044). Levels are those of the two clips measured on 2026-12-27. */
const SR = 16_000;
/** `[seconds, dB]` pieces of a tone. */
const sound = (...pieces: Array<[number, number]>) => {
  const out: number[] = [];
  for (const [s, db] of pieces) for (let i = 0; i < s * SR; i++) out.push(Math.sqrt(2) * 10 ** (db / 20) * Math.sin((2 * Math.PI * 300 * i) / SR));
  return new Float32Array(out);
};
const near = (span: { startMs: number; endMs: number } | undefined, startMs: number, endMs: number) => {
  expect(Math.abs(span!.startMs - startMs)).toBeLessThanOrEqual(40);
  expect(Math.abs(span!.endMs - endMs)).toBeLessThanOrEqual(40);
};

test("the line starts where it is heard, and the breath after a name is part of it", () => {
  near(speechSpan(sound([3.3, -90], [0.25, -17], [0.45, -80], [0.6, -20], [0.57, -92]), SR), 3300, 4600);
});
test("room tone is not speech, nor is a step long before the line", () => {
  near(speechSpan(sound([0.4, -68], [0.1, -25], [1.9, -68], [1.2, -15], [0.6, -68]), SR), 2400, 3600);
  expect(speechSpan(sound([4, -68]), SR)).toBeUndefined();
  expect(speechSpan(new Float32Array(SR), SR)).toBeUndefined();
});
test("0.3 s is kept each side, on whole frames, and never outside the clip", () => {
  expect(framesAround({ startMs: 3300, endMs: 4600 }, 124)).toEqual({ first: 72, count: 46 }); // 3.0 s to 4.9 s
  expect(framesAround({ startMs: 100, endMs: 5100 }, 124)).toEqual({ first: 0, count: 124 });
});
test("words timed on the Kokoro line are laid over the line as H3 spoke it", () => {
  const words = [{ word: "Pim,", startMs: 350, endMs: 700 }, { word: "watch", startMs: 800, endMs: 1350 }];
  expect(wordsOver(words, { startMs: 300, endMs: 2300 })).toEqual([{ word: "Pim,", startMs: 300, endMs: 1000 }, { word: "watch", startMs: 1200, endMs: 2300 }]);
  expect(wordsOver([], { startMs: 300, endMs: 2300 })).toEqual([]);
});
test("a real clip is cut to its line, picture and sound together", async () => {
  const dir = mkdtempSync(join(tmpdir(), "speech-"));
  const { path: ffmpeg } = await resolveFfmpeg();
  const [clip, out, quiet] = [join(dir, "clip.mp4"), join(dir, "out.mp4"), join(dir, "quiet.mp4")];
  const make = async (file: string, volume: string) => runOrThrow(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=64x64:rate=24", "-f", "lavfi", "-i", `aevalsrc=0.2*sin(2*PI*300*t)*${volume}:s=32000`, "-frames:v", "124", "-t", "5.1667", "-pix_fmt", "yuv420p", file]);
  await make(clip, "between(t\\,3\\,4)");
  const cut = await cutToSpeech(ffmpeg, clip, out, 124);
  expect(cut!.frames).toBeGreaterThanOrEqual(38);
  expect(cut!.frames).toBeLessThanOrEqual(41); // 1.6 s
  near(cut!.speech, 300, 1300);
  const probed = await runOrThrow(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-count_packets", "-show_entries", "stream=codec_type,nb_read_packets,duration", "-of", "json", out]);
  const { streams } = JSON.parse(probed.stdout) as { streams: Array<{ codec_type: string; nb_read_packets: string; duration: string }> };
  expect(Number(streams.find((s) => s.codec_type === "video")!.nb_read_packets)).toBe(cut!.frames);
  expect(Math.abs(Number(streams.find((s) => s.codec_type === "audio")!.duration) - cut!.frames / 24)).toBeLessThan(0.06);
  await make(quiet, "0");
  expect(await cutToSpeech(ffmpeg, quiet, out, 124)).toBeUndefined();
}, 30_000);
test("a click after the line is not part of it (Pim's shot, 2026-12-27); a last consonant is", () => {
  near(speechSpan(sound([1, -85], [1.3, -18], [0.4, -90], [0.05, -30]), SR), 1000, 2300);
  near(speechSpan(sound([1, -85], [1.3, -18], [0.06, -60], [0.05, -30], [0.5, -90]), SR), 1000, 2410);
  expect(speechSpan(sound([1, -85], [0.05, -20], [1, -85]), SR)).toBeUndefined();
});
