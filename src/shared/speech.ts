import { runOrThrow } from "@core/sidecar.ts";
import { H3_FPS } from "@shared/h3-prompt.ts";
import { readMonoPcm } from "@shared/wav.ts";

/**
 * Where a line is spoken in an H3 shot's own sound, and the shot cut to it (ADR 0044). H3 speaks
 * 2 to 3.4 s in, wherever it is asked to, so what comes before is somebody waiting.
 */
export interface Span { readonly startMs: number; readonly endMs: number }

const RATE = 16_000;
const BLOCK_MS = 20;
/** Speech stood 50 dB over the room in both clips measured; its quietest ends were 25 dB under its peak. */
const UNDER_PEAK_DB = 30;
/** Nothing as loud as this: there is no voice, only a room (-68 dB in the loudest one measured). */
const FAINT_DB = -50;
/** The pause after "Pim," was 0.45 s. ponytail: a pause over 0.9 s in a line cuts it in two, and a loud noise this near is kept; the stt words are the upgrade. */
const PAUSE_MS = 900;
/** A sound this short with nothing close to it is a click: H3 put one 0.4 s after a line. A last "t" is as short, but close. */
const CLICK_MS = 80, CLOSE_MS = 100;
const PAD_MS = 300;

interface Run { from: number; to: number; energy: number }
/** Runs of blocks, those no further apart than this made one. */
const joined = (runs: readonly Run[], gapMs: number): Run[] => runs.reduce<Run[]>((out, r) => {
  const last = out.at(-1);
  if (last === undefined || (r.from - last.to) * BLOCK_MS > gapMs) return [...out, { ...r }];
  last.to = r.to;
  last.energy += r.energy;
  return out;
}, []);

/** The loudest stretch of sound with no long pause in it; undefined when nobody speaks. */
export function speechSpan(pcm: Float32Array, sampleRate: number): Span | undefined {
  const size = Math.round((BLOCK_MS / 1000) * sampleRate);
  const power = Array.from({ length: Math.floor(pcm.length / size) }, (_, b) => {
    let sum = 0;
    for (let i = b * size; i < (b + 1) * size; i++) sum += pcm[i]! * pcm[i]!;
    return sum / size;
  });
  const db = power.map((p) => 10 * Math.log10(p + 1e-12));
  const peak = db.reduce((a, b) => Math.max(a, b), -Infinity);
  if (peak < FAINT_DB) return undefined;
  const loud = db.flatMap((level, b) => (level < peak - UNDER_PEAK_DB ? [] : [{ from: b, to: b + 1, energy: power[b]! }]));
  const sounds = joined(loud, CLOSE_MS).filter((r) => (r.to - r.from) * BLOCK_MS >= CLICK_MS);
  const [first, ...rest] = joined(sounds, PAUSE_MS);
  if (first === undefined) return undefined;
  const best = rest.reduce((a, r) => (r.energy > a.energy ? r : a), first);
  return { startMs: best.from * BLOCK_MS, endMs: best.to * BLOCK_MS };
}

/** The frames that hold the line and a breath each side. */
export function framesAround(span: Span, frames: number): { first: number; count: number } {
  const first = Math.max(0, Math.floor(((span.startMs - PAD_MS) * H3_FPS) / 1000));
  const end = Math.min(frames, Math.ceil(((span.endMs + PAD_MS) * H3_FPS) / 1000));
  return { first, count: end - first };
}

/** How much longer or shorter than our recording H3 may say the line before the lips no longer fit it: the one measured pair differed by 20 ms. */
const MAX_OFF_MS = 350;
/** What is cut out of H3's own sound around its voice, so none of it is heard under ours. */
const EDGE_MS = 80;

/** `voice`: whose is heard. `offByMs`: how much H3's line and ours differ in length. */
export interface Cut { readonly frames: number; readonly speech: Span; readonly voice: "ours" | "h3"; readonly offByMs: number }

/**
 * The clip cut to its line, picture and sound on the same frames, and where the line is in it. Undefined: nobody speaks.
 * With `voicePath`, the recording H3 was given is laid where H3 says it, over H3's own room (ADR 0054); one of another pace is not.
 */
export async function cutToSpeech(ffmpeg: string, clip: string, out: string, frames: number, o: { signal?: AbortSignal; voicePath?: string } = {}): Promise<Cut | undefined> {
  const theirs = speechSpan(await readMonoPcm(ffmpeg, clip, RATE), RATE);
  if (theirs === undefined) return undefined;
  const own = o.voicePath === undefined ? undefined : speechSpan(await readMonoPcm(ffmpeg, o.voicePath, RATE), RATE);
  const offByMs = own === undefined ? 0 : Math.abs((own.endMs - own.startMs) - (theirs.endMs - theirs.startMs));
  const ours = own !== undefined && offByMs <= MAX_OFF_MS ? own : undefined;
  const span = ours === undefined ? theirs : { startMs: theirs.startMs, endMs: theirs.startMs + ours.endMs - ours.startMs };
  const { first, count } = framesAround({ startMs: span.startMs, endMs: Math.max(span.endMs, theirs.endMs) }, frames);
  const [from, to] = [first / H3_FPS, (first + count) / H3_FPS];
  const room = `atrim=start=${from}:end=${to},asetpts=PTS-STARTPTS`;
  const quiet = `volume=0:enable='between(t,${Math.max(0, (theirs.startMs - EDGE_MS) / 1000 - from)},${(theirs.endMs + EDGE_MS) / 1000 - from})'`;
  const sound = ours === undefined ? `[0:a]${room}[a]` : [
    `[0:a]${room},${quiet},aresample=48000,aformat=channel_layouts=stereo[room]`,
    `[1:a]atrim=start=${ours.startMs / 1000}:end=${ours.endMs / 1000},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(span.startMs - from * 1000)}:all=1[voice]`,
    "[room][voice]amix=inputs=2:duration=first:normalize=0[a]",
  ].join(";");
  await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", clip, ...(ours === undefined ? [] : ["-i", o.voicePath!]),
    "-filter_complex", `[0:v]trim=start_frame=${first}:end_frame=${first + count},setpts=PTS-STARTPTS[v];${sound}`, "-map", "[v]", "-map", "[a]",
    "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", out], o.signal === undefined ? {} : { signal: o.signal });
  const lengthMs = Math.floor((count * 1000) / H3_FPS);
  const at = (ms: number) => Math.min(lengthMs, Math.max(0, Math.round(ms - from * 1000)));
  return { frames: count, speech: { startMs: at(span.startMs), endMs: at(span.endMs) }, voice: ours === undefined ? "h3" : "ours", offByMs };
}

/** Words timed on the recording H3 was given, laid over the line as H3 spoke it: the same words, at its own pace. */
export function wordsOver<W extends Span>(words: readonly W[], span: Span): W[] {
  const [from, to] = [words[0]?.startMs ?? 0, words.at(-1)?.endMs ?? 0];
  if (to <= from) return [];
  const at = (ms: number) => Math.round(span.startMs + ((ms - from) / (to - from)) * (span.endMs - span.startMs));
  return words.map((w) => ({ ...w, startMs: at(w.startMs), endMs: at(w.endMs) }));
}
