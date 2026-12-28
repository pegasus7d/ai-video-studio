import * as live from "@api/live.ts";
import { spawnRun, type SpawnOptions } from "@api/spawn-run.ts";
import { loadFormat, loadRecipe } from "@core/config/load.ts";
import { createDb } from "@core/db/client.ts";
import { allStages } from "@core/registry.ts";
import { MANIFEST } from "@core/tool.ts";
import { topoSort } from "@pipeline/topo.ts";
import { type Episode, hashOf, loadEpisode, picturesOf } from "@shared/episode.ts";
import { joinedFile, joinEpisode, joinFiles, joinPlan, type Joined } from "@shared/episode-join.ts";
import { EPISODE_PROFILE, type EpisodePlaces, nextScene, paintedMinutesOf, prepareScene, sceneOf, sceneRun, scenesOf } from "@shared/episode-make.ts";
import { estimateOf, type Estimate } from "@shared/estimate.ts";
import { existsSync, readFileSync } from "node:fs";

/** What the panel and the chat do with an episode (ADR 0056), the same for both: see it, make a scene of it, join it. */
export interface EpisodeOptions extends EpisodePlaces {
  readonly dbPath?: string; readonly profile?: string;
  readonly start?: (run: SpawnOptions) => void;
  /** Something is being made: the Mac has memory for one. */
  readonly busy?: () => boolean;
}
export type Act = { readonly ok: true; readonly says: string; readonly runId?: string } | { readonly ok: false; readonly status: 400 | 409; readonly says: string } | { readonly ask: Estimate };

const joining = new Map<string, { error?: string }>();
const db = (o: EpisodeOptions) => createDb(o.dbPath ?? MANIFEST);
export const scenesNow = (e: Episode, o: EpisodeOptions) => scenesOf(db(o), e, o.profile ?? EPISODE_PROFILE, o);
/** A scene that was just started is not in the manifest yet: what was started here, by episode and scene. */
const begun = new Map<string, string>();
const isBusy = (o: EpisodeOptions): boolean => (o.busy ?? (() => live.list().some((r) => r.status === "running") || [...joining.values()].some((j) => j.error === undefined)))();

/** An episode as it is drawn: the plan, and what is made of it. */
export async function episodeView(id: string, o: EpisodeOptions) {
  const e = loadEpisode(id, o.root), recipe = await loadRecipe(o.profile ?? EPISODE_PROFILE);
  const scenes = scenesNow(e, o), last = joinedFile(id, o);
  const joined = existsSync(last) ? JSON.parse(readFileSync(last, "utf8")) as Joined : undefined;
  const job = joining.get(id);
  return {
    ...e, next: nextScene(scenes)?.n,
    scenes: scenes.map((s) => {
      const runId = begun.get(`${id}/${s.n}`) ?? s.runId;
      return { ...sceneOf(e, s.n), ...s, ...(runId === undefined ? {} : { runId }), making: runId !== undefined && live.get(runId)?.status === "running", cost: estimateOf(recipe, paintedMinutesOf(sceneOf(e, s.n))).says };
    }),
    pictures: Object.fromEntries(Object.entries(picturesOf(e, o.root, o.seriesRoot)).map(([name, path]) => { const hash = hashOf(path); return [name, { hash, approved: e.approved[name] === hash }]; })),
    ...(joined === undefined ? {} : { joined }), joining: job !== undefined && job.error === undefined, ...(job?.error === undefined ? {} : { joinError: job.error }),
  };
}

export async function makeScene(id: string, n: number | undefined, o: EpisodeOptions & { confirmed?: boolean }): Promise<Act> {
  const e = loadEpisode(id, o.root), scenes = scenesNow(e, o);
  const s = n === undefined ? nextScene(scenes) : scenes.find((x) => x.n === n);
  if (s === undefined) return { ok: false, status: 400, says: n === undefined ? "Every scene is made. Say \"join the episode\"." : `There is no scene ${n}; the scenes are ${e.scenes.map((x) => x.n).join(", ")}.` };
  if (s.state === "made") return { ok: true, says: `Scene ${s.n} is made already, and is used as it is. Change its plan, or have one shot painted again.` };
  const stops = s.problems.filter((p) => p.level === "stop");
  if (stops.length > 0) return { ok: false, status: 400, says: `Scene ${s.n} is not ready: ${stops.map((p) => p.what).join("; ")}.` };
  if (isBusy(o)) return { ok: false, status: 409, says: "Something is being made. One scene at a time: ask again when it is done." };
  const cost = estimateOf(await loadRecipe(o.profile ?? EPISODE_PROFILE), paintedMinutesOf(sceneOf(e, s.n)));
  if (cost.ask && o.confirmed !== true) return { ask: { ...cost, says: `Scene ${s.n}: at most ${cost.says}` } };
  const runId = `run_${Date.now().toString(36)}`;
  (o.start ?? spawnRun)({ ...sceneRun(e, s.n, prepareScene(e, s.n, o), o.profile ?? EPISODE_PROFILE), runId, stages: topoSort(allStages()).map((x) => x.kind) });
  begun.set(`${id}/${s.n}`, runId);
  return { ok: true, says: `${e.title}, scene ${s.n}: ${s.name}`, runId };
}

/**
 * Starts the join and answers at once; the panel sees the film when it is there.
 * ponytail: inside the server, so a restart in those minutes loses it, and joining again costs nothing.
 */
export async function startJoin(id: string, o: EpisodeOptions & { anyway?: boolean }): Promise<Act> {
  const e = loadEpisode(id, o.root);
  const plan = joinPlan(e, scenesNow(e, o), joinFiles(e, o), o.anyway === undefined ? {} : { anyway: o.anyway });
  if ("problems" in plan) return { ok: false, status: 400, says: `Not joined yet: ${plan.problems.join("; ")}.` };
  if (isBusy(o)) return { ok: false, status: 409, says: "Something is being made. Join it when that is done." };
  const { canvas } = await loadFormat("formats/episode.yaml");
  joining.set(id, {});
  void joinEpisode(e, plan.parts, { ...o, canvas }).then(() => joining.delete(id), (err: unknown) => joining.set(id, { error: err instanceof Error ? err.message : String(err) }));
  return { ok: true, says: `Joining ${e.title}: ${plan.parts.length} parts. The film shows in the Workflow panel, under Episode.` };
}
