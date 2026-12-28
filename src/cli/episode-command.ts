import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { argvForRun } from "@api/spawn-run.ts";
import { loadFormat, loadRecipe } from "@core/config/load.ts";
import { createDb } from "@core/db/client.ts";
import { MANIFEST } from "@core/tool.ts";
import { type Episode, episodeIds, hashOf, loadEpisode, picturesOf, saveEpisode } from "@shared/episode.ts";
import { joinEpisode, joinFiles, joinPlan } from "@shared/episode-join.ts";
import { EPISODE_PROFILE, type EpisodePlaces, makeProblems, nextScene, paintedMinutesOf, prepareScene, sceneOf, sceneRun, scenesOf, type SceneState } from "@shared/episode-make.ts";
import { changeEpisode, type EpisodeOp } from "@shared/episode-ops.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";
import { estimateOf } from "@shared/estimate.ts";

const USAGE = `avs episode import <id> <dir> --series <id>       an episode from PLAN.md and SCENE-<n>.md
avs episode show [<id>]                           its scenes, and which are made
avs episode check <id> [--scene <n>]              what is wrong with the plan, before anything is made
avs episode edit <id> '<ops as JSON>'             the same change the workflow panel and the chat make
avs episode approve <id> <picture>... | --all     you looked at them beside the approved close-ups
avs episode make <id> [--scene <n>] [--yes]       make the scenes that are not made, one after another
avs episode join <id> [--anyway]                  hook, intro, title card, scenes, end screen: the film
  --profile <id>   mock-episode makes it with nothing real
`;
interface Said { readonly code: number; readonly out: string }
const time = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const sceneLine = (s: SceneState): string => {
  const stops = s.problems.filter((p) => p.level === "stop").length, wrong = s.film?.findings.filter((f) => f.level === "wrong").length ?? 0;
  return `  ${String(s.n).padStart(2)}  ${s.name.padEnd(36)} ${s.state}${s.film === undefined ? "" : `, ${time(s.film.durationMs)}`}${stops === 0 ? "" : `, ${stops} to put right first`}${wrong === 0 ? "" : `, ${wrong} wrong in the film`}`;
};

/** `avs episode` (ADR 0056): an episode from the command line, on the code the panel and the chat use. */
export async function episodeCommand(args: ReadonlyArray<string>, o: EpisodePlaces & { dbPath?: string; main: (argv: string[]) => Promise<number> }): Promise<Said> {
  const [verb, ...rest] = args;
  const flags: Record<string, string> = {}, words: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]!;
    if (["--yes", "--all", "--anyway"].includes(w)) flags[w.slice(2)] = "yes";
    else if (w.startsWith("--")) flags[w.slice(2)] = rest[++i] ?? "";
    else words.push(w);
  }
  const refuse = (says: string): Said => ({ code: 2, out: `${says}\n` });
  const [id = "", ...more] = words;
  if (verb === "show" && id === "") return { code: 0, out: `${episodeIds(o.root).join("\n") || "no episodes yet"}\n` };
  if (id === "" || !["import", "show", "check", "edit", "approve", "make", "join"].includes(verb ?? "")) return { code: 2, out: USAGE };
  try {
    if (verb === "import") {
      if (episodeIds(o.root).includes(id)) return refuse(`${id} is there already: change it with \`avs episode edit\`, or give this one another name`);
      if (more[0] === undefined || !existsSync(more[0]) || flags["series"] === undefined) return { code: 2, out: USAGE };
      const { episode, problems } = episodeFromTables(id, flags["series"], more[0], o.seriesRoot);
      saveEpisode(episode, o.root);
      return { code: 0, out: [`${id}: ${episode.scenes.length} scenes, ${episode.scenes.reduce((n, s) => n + s.shots.length, 0)} shots`, ...problems.map((p) => `  ! ${p}`), ""].join("\n") };
    }
    const e = loadEpisode(id, o.root), profile = flags["profile"] ?? EPISODE_PROFILE;
    if (flags["scene"] !== undefined) sceneOf(e, Number(flags["scene"]));
    if (verb === "edit") {
      let ops: unknown;
      try { ops = JSON.parse(more[0] ?? ""); } catch { return refuse(`the change is not JSON, e.g. '[{"op":"shot","scene":7,"shot":"02","set":{"line":"..."}}]'`); }
      const done = changeEpisode(id, ops, o.root);
      return done.ok ? { code: 0, out: `${done.described.join("\n")}\n` } : refuse(done.message);
    }
    if (verb === "approve") return approve(e, flags["all"] === undefined ? more : undefined, o);
    const manifest = o.dbPath ?? MANIFEST;
    mkdirSync(dirname(manifest), { recursive: true }); // a new clone has made nothing yet
    const db = createDb(manifest);
    if (verb === "check") {
      const found = e.scenes.filter((s) => flags["scene"] === undefined || s.n === Number(flags["scene"])).flatMap((s) => makeProblems(e, s.n, o).map((p) => ({ ...p, n: s.n })));
      return { code: found.some((p) => p.level === "stop") ? 1 : 0, out: `${found.map((p) => `${p.level === "stop" ? "STOP" : "look"}  scene ${p.n}, ${p.what}`).join("\n") || "nothing is wrong with the plan"}\n` };
    }
    const scenes = scenesOf(db, e, profile, o);
    if (verb === "show") {
      const next = nextScene(scenes);
      return { code: 0, out: [`${e.title} (${id}, ${e.series})`, ...scenes.map(sceneLine), next === undefined ? "every scene is made: avs episode join" : `next: scene ${next.n}`, ""].join("\n") };
    }
    if (verb === "join") {
      const plan = joinPlan(e, scenes, joinFiles(e, o), { anyway: flags["anyway"] !== undefined });
      if ("problems" in plan) return { code: 1, out: `not joined:\n${plan.problems.map((p) => `  ${p}`).join("\n")}\n` };
      const film = await joinEpisode(e, plan.parts, { ...o, canvas: (await loadFormat("formats/episode.yaml")).canvas });
      return { code: film.findings.length === 0 ? 0 : 1, out: [film.videoPath, `${time(film.durationMs)}, ${film.lufs.toFixed(1)} LUFS, peak ${film.peakDb.toFixed(1)} dB`, ...film.parts.map((p) => `  ${time(p.atMs)} ${p.name}`), ...film.findings.map((f) => `  ! ${f}`), `every second of it: ${film.sheetPath}`, ""].join("\n") };
    }
    return await make(e, scenes.filter((s) => (flags["scene"] === undefined ? s.state !== "made" : s.n === Number(flags["scene"]))), profile, flags["yes"] !== undefined, { ...o, again: () => scenesOf(db, e, profile, o) });
  } catch (err) { return refuse(err instanceof Error ? err.message : String(err)); }
}

function approve(e: Episode, names: ReadonlyArray<string> | undefined, o: EpisodePlaces): Said {
  const pictures = picturesOf(e, o.root, o.seriesRoot);
  const used = [...new Set(e.scenes.flatMap((s) => s.shots.map((x) => x.picture)))];
  const wanted = names ?? used.filter((n) => pictures[n] !== undefined);
  const gone = wanted.find((n) => pictures[n] === undefined);
  if (gone !== undefined || wanted.length === 0) return { code: 2, out: `${gone === undefined ? "say which pictures, or --all" : `there is no picture called ${gone}`}\n` };
  const ops: EpisodeOp[] = wanted.map((picture) => ({ op: "approve", picture, hash: hashOf(pictures[picture]!) }));
  for (let i = 0; i < ops.length; i += 20) {
    const done = changeEpisode(e.id, ops.slice(i, i + 20), o.root);
    if (!done.ok) return { code: 2, out: `${done.message}\n` };
  }
  return { code: 0, out: `${wanted.length} picture${wanted.length === 1 ? " is" : "s are"} approved: ${wanted.join(", ")}\n` };
}

/** The same arguments the app starts a scene with, without its `bun run <cli>`. */
const argvOf = (run: ReturnType<typeof sceneRun>): string[] => argvForRun({ ...run, runId: `run_${Date.now().toString(36)}`, stages: [] }, run.fixtureDir).slice(2);

async function make(e: Episode, todo: ReadonlyArray<SceneState>, profile: string, yes: boolean, o: EpisodePlaces & { main: (argv: string[]) => Promise<number>; again: () => SceneState[] }): Promise<Said> {
  const wanted = todo.filter((s) => s.state !== "made");
  if (wanted.length === 0) return { code: 0, out: "made already, and used as it is: change its plan to make it again\n" };
  const stops = wanted.flatMap((s) => s.problems.filter((p) => p.level === "stop").map((p) => `  scene ${s.n}, ${p.what}`));
  if (stops.length > 0) return { code: 2, out: `not made:\n${stops.join("\n")}\n` };
  const cost = estimateOf(await loadRecipe(profile), wanted.reduce((n, s) => n + paintedMinutesOf(sceneOf(e, s.n)), 0));
  if (cost.ask && !yes) return { code: 2, out: `${wanted.length} scene${wanted.length === 1 ? "" : "s"}: at most ${cost.says}. Say --yes to make ${wanted.length === 1 ? "it" : "them"}.\n` };
  const said: string[] = [];
  // One at a time: the Mac has memory for one, and a scene that failed is looked at before the next one is paid for.
  for (const s of wanted) {
    const code = await o.main(argvOf(sceneRun(e, s.n, prepareScene(e, s.n, o), profile)));
    const now = o.again().find((x) => x.n === s.n)!;
    said.push(sceneLine(now), ...(now.film?.findings ?? []).map((f) => `      ${f.level} at ${(f.atMs / 1000).toFixed(1)} s: ${f.what}`));
    if (code !== 0 || now.film === undefined) return { code: 1, out: `${said.join("\n")}\nstopped at scene ${s.n}; what is made is kept\n` };
  }
  return { code: 0, out: `${said.join("\n")}\n` };
}
