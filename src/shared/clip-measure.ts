import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import type { Measured } from "@core/timeline.ts";
import { clipLoudness } from "@shared/audio-graph.ts";
import { PHOTO, textIn } from "@shared/no-text.ts";
import { ocrWords } from "@shared/ocr.ts";
import { speechSpan } from "@shared/speech.ts";
import { readMonoPcm } from "@shared/wav.ts";

const RATE = 16_000;
/** Less than this between frames is a still picture. H3's quietest real shot moved over twice as much. */
const STILL = "scale=160:-2,freezedetect=n=0.0005:d=0.4";
const SILENT = "silencedetect=n=-50dB:d=0.4";
/** A stretch this close to an edge of the clip reaches it. */
const EDGE_MS = 100;

interface Stretch { readonly from: number; readonly to: number }

/** `freeze_start: 0`, `silence_end: 2.85 | …` as stretches; one never ended runs to the clip's end. */
function stretches(log: string, what: "freeze" | "silence", endMs: number): Stretch[] {
  const at = (edge: string) => [...log.matchAll(new RegExp(String.raw`${what}_${edge}: (-?[\d.]+)`, "gu"))].map((m) => Math.round(Number(m[1]) * 1000));
  const ends = at("end");
  return at("start").map((from, i) => ({ from: Math.max(0, from), to: ends[i] ?? endMs }));
}

/** Under a clip's own loudness by this much nothing is heard: -35 dB in a film whose clips are evened to -14 LUFS. */
const QUIET_UNDER_LU = 21;
/** The gap a "p" or a "t" leaves inside a word is shorter. */
const QUIET_MS = 200;
const QUIET_BLOCK_MS = 10;

/** Every stretch where no sample comes near the clip's loudness. */
export function quietIn(pcm: Float32Array, rate: number, lufs: number): Array<{ startMs: number; endMs: number }> {
  const under = 10 ** ((lufs - QUIET_UNDER_LU) / 20), size = Math.round(rate * QUIET_BLOCK_MS / 1000);
  const out: Array<{ startMs: number; endMs: number }> = [];
  for (let b = 0; b * size < pcm.length; b++) {
    if (pcm.subarray(b * size, (b + 1) * size).some((x) => Math.abs(x) >= under)) continue;
    const startMs = b * QUIET_BLOCK_MS, last = out.at(-1);
    if (last?.endMs === startMs) last.endMs = startMs + QUIET_BLOCK_MS; else out.push({ startMs, endMs: startMs + QUIET_BLOCK_MS });
  }
  return out.filter((q) => q.endMs - q.startMs >= QUIET_MS);
}

/** What is left when the dead stretches at each end go: still AND silent. Undefined: all of it is dead. */
function live(still: ReadonlyArray<Stretch>, silent: ReadonlyArray<Stretch>, endMs: number): Measured["live"] {
  const head = (s: ReadonlyArray<Stretch>) => s.find((x) => x.from <= EDGE_MS)?.to ?? 0;
  const tail = (s: ReadonlyArray<Stretch>) => s.find((x) => x.to >= endMs - EDGE_MS)?.from ?? endMs;
  const startMs = Math.min(head(still), head(silent)), stop = Math.max(tail(still), tail(silent));
  return stop > startMs ? { startMs, endMs: stop } : undefined;
}

/** Six moments of the clip as one picture, read once. Only what the reader is sure of. */
export async function writtenIn(ffmpeg: string, path: string, durationMs: number, signal?: AbortSignal): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), "avs-written-"));
  try {
    const sheet = join(dir, "sheet.png");
    await runOrThrow(ffmpeg, ["-v", "error", "-nostdin", "-y", "-i", path, "-vf", `fps=${6000 / durationMs},scale=540:-2,tile=3x2`, "-frames:v", "1", sheet], signal === undefined ? {} : { signal });
    return [...new Set(textIn(await ocrWords(sheet, dir, PHOTO)))];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** What is heard and seen in a clip: how loud it is, where it is spoken in, and where anything happens at all. */
export async function measureClip(ffmpeg: string, path: string, clip: { readonly durationMs: number; readonly hasAudio: boolean }, signal?: AbortSignal): Promise<Measured> {
  const opts = signal === undefined ? {} : { signal };
  const [lufs, pcm, log, written] = await Promise.all([
    clip.hasAudio ? clipLoudness(ffmpeg, path, signal) : undefined,
    clip.hasAudio ? readMonoPcm(ffmpeg, path, RATE) : undefined,
    runOrThrow(ffmpeg, ["-hide_banner", "-nostdin", "-nostats", "-i", path, "-vf", STILL, ...(clip.hasAudio ? ["-af", SILENT] : ["-an"]), "-f", "null", "-"], opts),
    clip.hasAudio ? writtenIn(ffmpeg, path, clip.durationMs, signal) : [],
  ]);
  const speech = pcm === undefined ? undefined : speechSpan(pcm, RATE);
  const silent = clip.hasAudio ? stretches(log.stderr, "silence", clip.durationMs) : [{ from: 0, to: clip.durationMs }];
  const alive = live(stretches(log.stderr, "freeze", clip.durationMs), silent, clip.durationMs);
  const quiet = pcm === undefined || lufs === undefined ? [] : quietIn(pcm, RATE, lufs);
  return { ...(lufs === undefined ? {} : { lufs }), ...(speech === undefined ? {} : { speech }), ...(alive === undefined ? {} : { live: alive }), ...(quiet.length === 0 ? {} : { quiet }), ...(written.length === 0 ? {} : { written }) };
}
