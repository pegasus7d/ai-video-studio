import { runOrThrow } from "@core/sidecar.ts";
import { AUDIO_ARGS } from "@shared/encode.ts";

/**
 * A finished film measured, not looked at (ADR 0056): where it stands still, is black or silent, and how loud it is. The
 * limits are the ones Episode 1 was checked with. One scene and the joined film are measured the same way.
 */
export interface Fault { readonly kind: "frozen" | "black" | "silent"; readonly atMs: number; readonly ms: number }
/** The loudness of a scene, and of the film (YouTube's). A true peak over -1 dB is heard as a crackle once it is AAC. */
export const SCENE_LUFS = -16, FILM_LUFS = -14, PEAK_DB = -1;

const ms = (s: string | undefined): number => Math.max(0, Math.round(Number(s) * 1000));
/** ffmpeg's lines as faults, in film order. One still going at the end has no length of its own: it lasts to the end. */
export function faultsOf(stderr: string, durationMs: number): Fault[] {
  const out: Fault[] = [];
  for (const [kind, name] of [["frozen", "freeze"], ["silent", "silence"]] as const) {
    let start: number | undefined;
    for (const m of stderr.matchAll(new RegExp(`${name}_(start|duration): ?(-?[\\d.]+)`, "gu"))) {
      if (m[1] === "start") start = Number(m[2]) * 1000;
      else if (start !== undefined) { out.push({ kind, atMs: Math.max(0, Math.round(start)), ms: Math.round(Number(m[2]) * 1000) + (start < 0 ? Math.round(-start) : 0) }); start = undefined; }
    }
    if (start !== undefined) out.push({ kind, atMs: Math.max(0, Math.round(start)), ms: durationMs - Math.max(0, Math.round(start)) });
  }
  for (const m of stderr.matchAll(/black_start:([\d.]+) black_end:[\d.]+ black_duration:([\d.]+)/gu)) out.push({ kind: "black", atMs: ms(m[1]), ms: ms(m[2]) });
  return out.sort((a, b) => a.atMs - b.atMs);
}

const FAULT: Record<Fault["kind"], string> = { frozen: "the picture stands still", black: "the picture is black", silent: "it is silent" };
export const sayFault = (f: Fault): string => `${FAULT[f.kind]} for ${(f.ms / 1000).toFixed(1)} s`;

export async function measureFilm(ffmpeg: string, path: string, durationMs: number, signal?: AbortSignal): Promise<Fault[]> {
  const { stderr } = await runOrThrow(ffmpeg, ["-hide_banner", "-nostdin", "-nostats", "-i", path, "-vf", "freezedetect=n=0.002:d=1.2,blackdetect=d=0.3:pix_th=0.06",
    "-af", "silencedetect=n=-45dB:d=0.8", "-f", "null", "-"], signal === undefined ? {} : { signal });
  return faultsOf(stderr, durationMs);
}

/** Loudness and true peak, after `through` when given. */
async function heard(ffmpeg: string, path: string, through: string, signal?: AbortSignal): Promise<{ lufs: number; peakDb: number }> {
  const { stderr } = await runOrThrow(ffmpeg, ["-hide_banner", "-nostdin", "-nostats", "-i", path, "-vn", "-af", `${through}ebur128=peak=true:framelog=quiet`, "-f", "null", "-"], signal === undefined ? {} : { signal });
  const read = (re: RegExp): number => { const n = Number(re.exec(stderr)?.[1]); return Number.isFinite(n) ? n : -70; };
  return { lufs: read(/Integrated loudness:\s+I:\s+(\S+) LUFS/u), peakDb: read(/True peak:\s+Peak:\s+(\S+) dBFS/u) };
}

/** A peak that AAC can add to and stay under -1. */
const LIMIT = "aresample=192000,alimiter=limit=0.79:level=disabled:attack=5:release=60,aresample=48000,";

/**
 * The film with its sound at a loudness: one even gain with a limiter after it, measured again until it is there. Not
 * `loudnorm`: it lifts the quiet between two lines, and the night is heard breathing. The picture is copied.
 */
export async function levelTo(ffmpeg: string, from: string, to: string, lufs: number, signal?: AbortSignal): Promise<{ lufs: number; peakDb: number }> {
  let gain = 0;
  const chain = () => `volume=${gain.toFixed(2)}dB,${LIMIT}`;
  for (let go = 0; go < 4; go++) {
    const now = await heard(ffmpeg, from, go === 0 ? "" : chain(), signal);
    if (now.lufs <= -69 || (go > 0 && Math.abs(lufs - now.lufs) < 0.2)) break;
    gain += lufs - now.lufs;
  }
  await runOrThrow(ffmpeg, ["-y", "-v", "error", "-nostdin", "-i", from, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", chain().slice(0, -1), ...AUDIO_ARGS, "-movflags", "+faststart", to], signal === undefined ? {} : { signal });
  return await heard(ffmpeg, to, "", signal);
}

/** What is wrong with a loudness, or nothing. */
export function loudnessFault(m: { lufs: number; peakDb: number }, lufs: number): string | undefined {
  if (Math.abs(m.lufs - lufs) > 1) return `it is ${m.lufs.toFixed(1)} LUFS, and should be ${lufs}`;
  return m.peakDb > PEAK_DB ? `its loudest moment is ${m.peakDb.toFixed(1)} dB, over ${PEAK_DB}` : undefined;
}

/** A frame a second on one picture, ten to a row. */
export async function contactSheet(ffmpeg: string, path: string, durationMs: number, to: string, signal?: AbortSignal): Promise<void> {
  await runOrThrow(ffmpeg, ["-y", "-v", "error", "-nostdin", "-i", path, "-vf", `fps=1,scale=256:-2,tile=10x${Math.ceil(Math.max(1, durationMs / 1000) / 10)}`, "-frames:v", "1", to], signal === undefined ? {} : { signal });
}
