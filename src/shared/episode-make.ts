import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { desc, eq } from "drizzle-orm";
import { stringify } from "yaml";
import type { Db } from "@core/db/client.ts";
import { runs } from "@core/db/schema.ts";
import { hashJson } from "@core/hash.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { type Episode, type EpisodeScene, hashOf, PARTS, picturesOf, shotIndex } from "@shared/episode.ts";
import { type PlanProblem, planProblems, spokenSeconds } from "@shared/episode-check.ts";
import { sceneBrief } from "@shared/episode-scene.ts";
import { SceneChecked } from "@shared/scene-checked.ts";
import { loadLibrary } from "@shared/sounds.ts";

/**
 * A scene made (ADR 0056): a folder with everything it is made from, and an ordinary run of it. A scene is made when a run
 * of its folder ended with a checked film; the folder is named by its content, so nothing else has to remember that.
 */
export interface EpisodePlaces { readonly root?: string | undefined; readonly seriesRoot?: string | undefined; /** Where what is made is kept. */ readonly store?: string | undefined }
/** What a scene is made with. `AVS_EPISODE_PROFILE=mock-episode` lets the app and the chat be tried with nothing real. */
export const EPISODE_PROFILE = process.env["AVS_EPISODE_PROFILE"] ?? "episode";
const storeOf = (id: string, o: EpisodePlaces): string => resolve(o.store ?? "artifacts", "episodes", id);
export const sceneOf = (e: Episode, n: number): EpisodeScene => {
  const scene = e.scenes.find((s) => s.n === n);
  if (scene === undefined) throw new Error(`there is no scene ${n}; the scenes are ${e.scenes.map((s) => s.n).join(", ") || "none yet"}`);
  return scene;
};

/** A sound as the plan writes it: a name of the library or words to make it from, "×3" for how often, "@1.5" for when. */
function cueOf(text: string, shot: number | string, loops: boolean, library: Readonly<Record<string, unknown>>) {
  const at = /@\s*([\d.]+)\s*s?$/u.exec(text), hits = /×\s*(\d+)/u.exec(text);
  const words = text.replace(/@\s*[\d.]+\s*s?$/u, "").replace(/×\s*\d+/u, "").trim();
  const place = { shot, ...(at === null || loops ? {} : { at: Number(at[1]) }) };
  const name = words.toLowerCase().replaceAll(/\s+/gu, "-");
  return Object.hasOwn(library, name) ? { ...place, sound: name } : { ...place, make: words, ...(loops ? { loops: true } : hits === null ? {} : { hits: Math.min(40, Number(hits[1])) }) };
}
export function sceneSounds(scene: EpisodeScene, library: Readonly<Record<string, unknown>> = loadLibrary()) {
  const [first, last] = [scene.shots[0], scene.shots.at(-1)];
  if (first === undefined || last === undefined) return [];
  // `sounds.yaml` counts shots from 1, and a scene's are numbered in tens.
  const of = (id: string): number => shotIndex(id) + 1;
  return [
    ...scene.bed.map((b) => cueOf(b, `${of(first.id)}-${of(last.id)}`, true, library)),
    ...scene.shots.flatMap((s) => s.sounds.map((x) => cueOf(x, of(s.id), false, library))),
  ];
}

function folderOf(e: Episode, n: number, o: EpisodePlaces): { dir: string; files: Record<string, string> } {
  const pictures = picturesOf(e, o.root, o.seriesRoot);
  const sounds = stringify(sceneSounds(sceneOf(e, n)));
  const brief = (paths: boolean) => sceneBrief(e, n, pictures, { paths, ...(o.seriesRoot === undefined ? {} : { seriesRoot: o.seriesRoot }) });
  return {
    dir: join(storeOf(e.id, o), `scene-${n}`, hashJson({ brief: brief(false), sounds }).slice(0, 16)),
    files: { "script.txt": brief(true), "sounds.yaml": sounds, "topic.txt": `${e.title}: ${sceneOf(e, n).name}` },
  };
}
/** Writes the scene's folder, which `avs run` reads as any other story's. */
export function prepareScene(e: Episode, n: number, o: EpisodePlaces = {}): string {
  const { dir, files } = folderOf(e, n, o);
  mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
}

/**
 * The run a scene is made by. The project is the scene, whatever its plan says today: that is where unchanged lines and shots
 * are found again. No animate level: it would make a clip of a STILL.
 */
export const sceneRun = (e: Episode, n: number, dir: string, profileId: string) =>
  ({ fixtureDir: dir, profileId, formatId: "episode", projectId: `${e.id}-scene-${n}`, language: e.language, animate: "off" as const, minutes: 1 });

export function makeProblems(e: Episode, n: number, o: EpisodePlaces = {}): PlanProblem[] {
  return planProblems(e, sceneOf(e, n), Object.fromEntries(Object.entries(picturesOf(e, o.root, o.seriesRoot)).map(([name, path]) => [name, hashOf(path)])));
}

/** What H3 adds to a line: the time it takes to begin, and to end (`video`'s stage). */
const AROUND_LINE_S = 3.3, ACT_S = 4.4;
/** Minutes of painted film. ponytail: at most; a scene made before pays only for its new shots, which only the run knows. */
export const paintedMinutesOf = (scene: EpisodeScene): number =>
  scene.shots.filter((s) => s.kind !== "STILL").reduce((n, s) => n + (s.line === undefined ? s.seconds ?? ACT_S : spokenSeconds(s.line) + AROUND_LINE_S), 0) / 60;

export interface SceneState {
  readonly n: number; readonly name: string; readonly part: EpisodeScene["part"];
  /** `changed`: a film of an earlier plan of it is there, not of this one. `failed`: the last run of this plan ended without a film. */
  readonly state: "made" | "failed" | "changed" | "not made";
  readonly runId?: string; readonly film?: SceneChecked; readonly problems: ReadonlyArray<PlanProblem>;
}

/** Every scene, with the film of it as it is planned now. */
export function scenesOf(db: Db, e: Episode, profile: string, o: EpisodePlaces = {}): SceneState[] {
  return e.scenes.map((s): SceneState => {
    const problems = makeProblems(e, s.n, o);
    const base = { n: s.n, name: s.name, part: s.part, problems };
    const ran = db.select().from(runs).where(eq(runs.projectId, `${e.id}-scene-${s.n}`)).orderBy(desc(runs.startedAt)).all().filter((r) => r.profileId === profile);
    let dir: string | undefined;
    try { dir = folderOf(e, s.n, o).dir; } catch { /* A picture is missing: it is not made, and `problems` says why. */ }
    const own = ran.filter((r) => r.fixtureDir === dir);
    for (const r of own) {
      const film = artifactsUsedBy(db, r.runId).find((a) => a.stage === "check" && a.status === "ok");
      const read = SceneChecked.safeParse(film?.out);
      if (read.success && existsSync(read.data.videoPath)) return { ...base, state: "made", runId: r.runId, film: read.data };
    }
    const last = own[0] ?? ran[0];
    return { ...base, state: own.length > 0 ? "failed" : ran.length > 0 ? "changed" : "not made", ...(last === undefined ? {} : { runId: last.runId }) };
  });
}

/** The next scene to make: the first in film order without a film of its plan. */
export const nextScene = (scenes: ReadonlyArray<SceneState>): SceneState | undefined =>
  [...scenes].sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || a.n - b.n).find((s) => s.state !== "made");
