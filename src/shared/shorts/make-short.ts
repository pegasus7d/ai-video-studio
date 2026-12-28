import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { runOrThrow } from "@core/sidecar.ts";
import type { Channel } from "@shared/channel/channel.ts";
import type { EpisodeFolder } from "@shared/channel/episode-folder.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { focusOf } from "@shared/saliency.ts";
import { FPS, type Framed, framesOf, hearArgs, levelArgs, OUT, pictureArgs, soundArgs } from "@shared/shorts/cut-args.ts";
import { type FindFaces, findFaces } from "@shared/shorts/faces.ts";
import { type Look, piecesOf, windowByHand, windowFor } from "@shared/shorts/reframe.ts";
import { MAX_S, type Short, shortFile, shortsDir } from "@shared/shorts/shorts-file.ts";
import { drawCards } from "@shared/shorts/title-card.ts";
import { probeFile } from "@shared/video-probe.ts";

/** What was measured on the finished file. `problems` empty: it passed. */
export const Made = z.object({
  id: z.string(), seconds: z.number(), width: z.number(), height: z.number(), lufs: z.number(), peakDb: z.number(),
  /** Of the seconds with a face in the episode's own picture, those with a face in the Short's. */
  faces: z.object({ kept: z.number(), of: z.number() }), problems: z.array(z.string()), sheet: z.string(),
});
export type Made = z.infer<typeof Made>;
export const madeFile = (e: EpisodeFolder, id: Short["id"]): string => join(shortsDir(e), "work", `${id}.json`);
export const madeOf = (e: EpisodeFolder, id: Short["id"]): Made | undefined =>
  (existsSync(madeFile(e, id)) && existsSync(shortFile(e, id)) ? Made.parse(JSON.parse(readFileSync(madeFile(e, id), "utf8"))) : undefined);

/** A new shot, on a small copy of the picture: Episode 1's plain cuts scored 0.13 and up, moves within a shot under 0.1. */
const CUT = 0.12;
/** The film's own cuts inside a stretch, as frames of the film. */
export async function cutsIn(ffmpeg: string, film: string, from: number, to: number): Promise<number[]> {
  const a = Math.round(from * FPS), n = Math.round(to * FPS) - a;
  const { stdout } = await runOrThrow(ffmpeg, ["-hide_banner", "-nostdin", "-reinit_filter", "0", "-ss", Math.max(0, (a - 0.5) / FPS).toFixed(5), "-i", film, "-an",
    "-vf", `fps=${FPS},trim=end_frame=${n},scale=320:180,select='gte(scene,${CUT})',metadata=print:file=-`, "-f", "null", "-"]);
  return [...stdout.matchAll(/pts_time:([\d.]+)/gu)].map((m) => a + Math.round(Number(m[1]) * FPS)).filter((f) => f > a);
}

export interface MakeDeps { readonly find?: FindFaces; readonly say?: (line: string) => void; /** Write over a file that this did not make. */ readonly force?: boolean }

export async function makeShort(e: EpisodeFolder, short: Short, channel: Channel, o: MakeDeps = {}): Promise<Made> {
  const { path: ffmpeg } = await resolveFfmpeg(), out = shortFile(e, short.id), say = o.say ?? (() => {});
  if (existsSync(out) && !existsSync(madeFile(e, short.id)) && o.force !== true) throw new Error(`${out} is there and was not made by this: move it away, or say --force`);
  const work = join(shortsDir(e), "work"), at = (name: string): string => join(work, `${short.id}-${name}`);
  mkdirSync(work, { recursive: true });
  const film = await probeFile(e.film), src = { width: film.width, height: film.height };
  if (src.width * 9 < src.height * 16 - 16) throw new Error(`${basename(e.film)} is ${src.width}x${src.height}; a Short is cut from a 16:9 film`);

  say(`${short.id}: finding the shots and the faces`);
  const cuts = (await Promise.all(short.parts.map((p) => cutsIn(ffmpeg, e.film, p.from, p.to)))).flat();
  const pieces = piecesOf(short.parts, cuts, FPS);
  const times = pieces.flatMap((p) => [0.1, 0.5, 0.9].map((k) => (p.from + k * (p.to - 1 - p.from)) / FPS));
  let looks: Look[];
  let blind: string | undefined;
  try { looks = await (o.find ?? findFaces)(e.film, times); } catch (err) { blind = `faces were not looked for: ${err instanceof Error ? err.message : String(err)}`; looks = times.map(() => ({ faces: [], people: [] })); }
  const framed: Framed[] = [];
  for (const [i, p] of pieces.entries()) {
    const hand = short.framing.find((f) => f.at * FPS >= p.from && f.at * FPS < p.to), seen = looks.slice(i * 3, i * 3 + 3);
    if (hand !== undefined) { framed.push({ ...p, window: windowByHand(hand, src) }); continue; }
    let focus: number | undefined;
    if (seen.every((l) => l.faces.length + l.people.length === 0)) {
      const still = at("focus.jpg");
      await runOrThrow(ffmpeg, ["-v", "error", "-y", "-nostdin", "-ss", s((p.from + p.to) / 2), "-i", e.film, "-frames:v", "1", still]);
      focus = (await focusOf(still)).x * src.width;
    }
    framed.push({ ...p, window: windowFor(seen, src, focus) });
  }

  say(`${short.id}: ${framed.length} shots, sound and picture`);
  await drawCards({ title: short.title, end: short.end, font: channel.font, logo: channel.logo, top: at("top.png"), card: at("end.png") });
  await runOrThrow(ffmpeg, soundArgs(e.film, pieces, at("raw.wav")));
  const { stderr } = await runOrThrow(ffmpeg, hearArgs(at("raw.wav")));
  await runOrThrow(ffmpeg, levelArgs(at("raw.wav"), stderr, at("level.wav")));
  const making = at("making.mp4");
  await runOrThrow(ffmpeg, pictureArgs({ film: e.film, src, pieces: framed, top: at("top.png"), end: at("end.png"), wav: at("level.wav"), to: making }));

  say(`${short.id}: checking it`);
  const sheet = out.replace(/\.mp4$/u, ".contact.jpg"), made = await check(ffmpeg, making, short.id, e.film, framed, sheet, o.find ?? findFaces, blind);
  renameSync(making, out);
  writeFileSync(at("frames.json"), JSON.stringify(framed, null, 1));
  writeFileSync(madeFile(e, short.id), JSON.stringify(made, null, 1));
  return made;
}
const s = (frames: number): string => (frames / FPS).toFixed(5);

/** Length, size, loudness, and a look at every second: is a face that is in the episode's picture in the Short's too? */
async function check(ffmpeg: string, file: string, id: string, film: string, pieces: ReadonlyArray<Framed>, sheet: string, find: FindFaces, blind: string | undefined): Promise<Made> {
  const p = await probeFile(file), planned = framesOf(pieces) / FPS, seconds = Array.from({ length: Math.floor(planned) }, (_, i) => i + 0.5);
  const { stderr } = await runOrThrow(ffmpeg, ["-hide_banner", "-nostats", "-nostdin", "-i", file, "-vn", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"]);
  const read = (re: RegExp): number => { const n = Number(re.exec(stderr)?.[1]); return Number.isFinite(n) ? n : -70; };
  const lufs = read(/Integrated loudness:\s+I:\s+(\S+) LUFS/u), peakDb = read(/True peak:\s+Peak:\s+(\S+) dBFS/u);
  await runOrThrow(ffmpeg, ["-v", "error", "-y", "-nostdin", "-i", file, "-vf", `fps=1,scale=216:384,tile=10x${Math.ceil((planned + 1) / 10)}`, "-frames:v", "1", "-q:v", "3", sheet]);
  const inFilm = (t: number): number => { let left = Math.floor(t * FPS); for (const x of pieces) { if (left < x.to - x.from) return (x.from + left) / FPS; left -= x.to - x.from; } return pieces.at(-1)!.to / FPS; };
  let faces = { kept: 0, of: 0 };
  if (blind === undefined) {
    const [whole, upright] = [await find(film, seconds.map(inFilm)), await find(file, seconds)];
    const had = whole.map((l) => l.faces.length > 0);
    faces = { kept: had.filter((h, i) => h && (upright[i]?.faces.length ?? 0) > 0).length, of: had.filter(Boolean).length };
  }
  const problems = [
    ...(Math.abs(p.durationMs / 1000 - planned) > 0.1 ? [`it is ${(p.durationMs / 1000).toFixed(2)} s and was planned as ${planned.toFixed(2)} s`] : []),
    ...(p.durationMs >= MAX_S * 1000 ? [`it is ${(p.durationMs / 1000).toFixed(1)} s, not under ${MAX_S}`] : []),
    ...(p.width !== OUT.width || p.height !== OUT.height ? [`it is ${p.width}x${p.height}`] : []),
    ...(Math.abs(lufs + 14) > 1 ? [`it is ${lufs.toFixed(1)} LUFS, and should be -14`] : []), ...(peakDb > -1 ? [`its loudest moment is ${peakDb.toFixed(1)} dB, over -1`] : []),
    ...(faces.of > 0 && faces.kept / faces.of < 0.8 ? [`a face is missing in ${faces.of - faces.kept} of ${faces.of} seconds: look at the sheet, and frame those shots by hand`] : []),
    ...(blind === undefined ? [] : [blind]),
  ];
  return { id, seconds: p.durationMs / 1000, width: p.width, height: p.height, lufs, peakDb, faces, problems, sheet: basename(sheet) };
}
