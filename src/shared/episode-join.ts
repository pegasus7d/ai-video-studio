import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { AUDIO_ARGS, TO_BT709, videoArgs } from "@shared/encode.ts";
import { type Episode, episodeDir, shotIndex } from "@shared/episode.ts";
import type { EpisodePlaces, SceneState } from "@shared/episode-make.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { contactSheet, FILM_LUFS, levelTo, loudnessFault, measureFilm, sayFault } from "@shared/film-measure.ts";
import { hashJson } from "@core/hash.ts";
import { loadSeries } from "@shared/series.ts";
import { probeFile } from "@shared/video-probe.ts";

/**
 * The film of an episode (ADR 0056): hook → the series' intro → title card → the story → the riddle → the viewer's answer →
 * the end. Cut from the scenes' checked films, brought to -14 LUFS and measured again.
 */
export interface Part { readonly name: string; readonly path: string; readonly fromMs: number; readonly toMs: number; /** A card stands still on purpose. */ readonly still?: true }
export interface JoinFiles { readonly intro?: string | undefined; readonly titleCard?: string | undefined; readonly endScreen?: string | undefined }
const NAMES = { intro: "Intro", titleCard: "Title card", endScreen: "End screen" } as const;
/** The whole of a file whose length is not known yet. */
const ALL = -1;

/** What goes into the film and in what order, or everything that keeps it from being joined. */
export function joinPlan(e: Episode, scenes: ReadonlyArray<SceneState>, files: JoinFiles, o: { anyway?: boolean } = {}): { parts: Part[] } | { problems: string[] } {
  const problems: string[] = [];
  if (scenes.length === 0) problems.push("the episode has no scenes yet");
  const shotName = (n: number, index: number): string => e.scenes.find((s) => s.n === n)?.shots.find((s) => shotIndex(s.id) === index)?.id ?? String(index);
  for (const s of scenes) {
    if (s.film === undefined) problems.push(s.state === "changed" ? `scene ${s.n} has changed since it was made` : `scene ${s.n} is not made`);
    else if (o.anyway !== true) for (const f of s.film.findings) if (f.level === "wrong") problems.push(`scene ${s.n}${f.shot === undefined ? "" : `, shot ${shotName(s.n, f.shot)}`}, at ${(f.atMs / 1000).toFixed(1)} s: ${f.what}`);
  }
  if (problems.length > 0) return { problems };
  const hook: Part[] = [];
  if (e.hook !== undefined) {
    const film = scenes.find((s) => s.n === e.hook!.scene)!.film!;
    for (const id of e.hook.shots) {
      const at = film.shots.find((s) => s.index === shotIndex(id));
      if (at === undefined) return { problems: [`the hook's shot ${id} is not in the film of scene ${e.hook.scene}`] };
      const before = hook.at(-1);
      // Shots that follow each other in the scene are one piece: no cut in the sound between them.
      if (before?.toMs === at.startMs) hook[hook.length - 1] = { ...before, toMs: at.startMs + at.durationMs };
      else hook.push({ name: "Hook", path: film.videoPath, fromMs: at.startMs, toMs: at.startMs + at.durationMs });
    }
  }
  const file = (key: keyof JoinFiles): Part[] => (files[key] === undefined ? [] : [{ name: NAMES[key], path: files[key], fromMs: 0, toMs: ALL, ...(key === "intro" ? {} : { still: true as const }) }]);
  return { parts: [...hook, ...file("intro"), ...file("titleCard"), ...scenes.map((s) => ({ name: s.name, path: s.film!.videoPath, fromMs: 0, toMs: s.film!.durationMs })), ...file("endScreen")] };
}

/** The series' intro and the episode's own cards. One that is named and not there is an error, not a film without it. */
export function joinFiles(e: Episode, o: EpisodePlaces = {}): JoinFiles {
  const own = (name: string | undefined): string | undefined => {
    if (name === undefined) return undefined;
    const path = resolve(episodeDir(e.id, o.root), name);
    if (!existsSync(path)) throw new Error(`${path} is not there`);
    return path;
  };
  return { intro: loadSeries(e.series, o.seriesRoot).intro, titleCard: own(e.titleCard), endScreen: own(e.endScreen) };
}

export interface Canvas { readonly width: number; readonly height: number; readonly fps: number }
/** 20 ms at both ends of a part: a cut in the middle of a sound is a click. */
const EDGE_S = 0.02;

function joinArgs(parts: ReadonlyArray<Part & { readonly audio: boolean }>, c: Canvas, to: string): string[] {
  const fit = `scale=${c.width}:${c.height}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${c.width}:${c.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${c.fps},format=yuv420p`;
  const graph = parts.map((p, i) => {
    const s = (p.toMs - p.fromMs) / 1000, cut = `${p.fromMs / 1000}:${p.toMs / 1000}`;
    const edge = Math.min(EDGE_S, s / 2), edges = `afade=t=in:d=${edge},afade=t=out:st=${(s - edge).toFixed(3)}:d=${edge}`;
    return `[${i}:v]trim=${cut},setpts=PTS-STARTPTS,${fit}[v${i}];${p.audio ? `[${i}:a]atrim=${cut},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${s},${edges}` : `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${s}`}[a${i}]`;
  });
  return ["-y", "-v", "error", "-nostdin", ...parts.flatMap((p) => ["-i", p.path]), "-filter_complex",
    `${graph.join(";")};${parts.map((_p, i) => `[v${i}][a${i}]`).join("")}concat=n=${parts.length}:v=1:a=1[v0][a];[v0]scale=${TO_BT709}[v]`,
    "-map", "[v]", "-map", "[a]", ...AUDIO_ARGS, ...videoArgs({ crf: 16, preset: "medium", fps: c.fps }), to];
}

export interface Joined {
  readonly videoPath: string; readonly sheetPath: string; readonly durationMs: number; readonly lufs: number; readonly peakDb: number;
  /** Where each part begins: the film's chapters. */
  readonly parts: ReadonlyArray<{ readonly name: string; readonly atMs: number }>;
  readonly findings: ReadonlyArray<string>;
}
/** What the last join left, beside its film. */
export const joinedFile = (id: string, o: EpisodePlaces = {}): string => join(resolve(o.store ?? "artifacts", "episodes", id), "film.json");

export async function joinEpisode(e: Episode, parts: ReadonlyArray<Part>, o: EpisodePlaces & { canvas: Canvas; signal?: AbortSignal }): Promise<Joined> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const known = await Promise.all(parts.map(async (p) => { const f = await probeFile(p.path); return { ...p, toMs: p.toMs === ALL ? f.durationMs : Math.min(p.toMs, f.durationMs), audio: f.hasAudio }; }));
  const dir = resolve(o.store ?? "artifacts", "episodes", e.id);
  mkdirSync(dir, { recursive: true });
  // Named by what is in it: a film somebody is watching is never written over.
  const name = `film-${hashJson(known).slice(0, 10)}`;
  const [raw, videoPath, sheetPath] = [join(dir, `${name}.raw.mp4`), join(dir, `${name}.mp4`), join(dir, `${name}.frames.jpg`)];
  await runOrThrow(ffmpeg, joinArgs(known, o.canvas, raw), o.signal === undefined ? {} : { signal: o.signal });
  const level = await levelTo(ffmpeg, raw, videoPath, FILM_LUFS, o.signal);
  rmSync(raw);
  const { durationMs } = await probeFile(videoPath);
  let at = 0;
  const placed = known.map((p) => { const from = at; at += p.toMs - p.fromMs; return { ...p, atMs: from, endMs: at }; });
  const inPart = (ms: number) => placed.find((p) => ms >= p.atMs && ms < p.endMs);
  const loud = loudnessFault(level, FILM_LUFS);
  const findings = [...(loud === undefined ? [] : [loud]), ...(await measureFilm(ffmpeg, videoPath, durationMs, o.signal)).flatMap((f) => {
    const part = inPart(f.atMs + Math.min(200, f.ms / 2));
    return part?.still === true && f.kind === "frozen" ? [] : [`${part?.name ?? "the end"}, at ${(f.atMs / 1000).toFixed(1)} s: ${sayFault(f)}`];
  })];
  await contactSheet(ffmpeg, videoPath, durationMs, sheetPath, o.signal);
  const done: Joined = { videoPath, sheetPath, durationMs, ...level, parts: placed.filter((p, i) => p.name !== placed[i - 1]?.name).map((p) => ({ name: p.name, atMs: p.atMs })), findings };
  writeFileSync(joinedFile(e.id, o), JSON.stringify(done, null, 2));
  return done;
}
