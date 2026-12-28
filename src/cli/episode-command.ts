import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { asc, eq } from "drizzle-orm";
import { argvForRun } from "@api/spawn-run.ts";
import { loadFormat, loadRecipe } from "@core/config/load.ts";
import { createDb, type Db } from "@core/db/client.ts";
import { stageRuns } from "@core/db/schema.ts";
import { MANIFEST } from "@core/tool.ts";
import { type Episode, type EpisodeShot, episodeIds, hashOf, loadEpisode, picturesOf, saveEpisode } from "@shared/episode.ts";
import { episodeSaid } from "@shared/episode-intent.ts";
import { joinEpisode, joinFiles, joinPlan } from "@shared/episode-join.ts";
import { EPISODE_PROFILE, type EpisodePlaces, nextScene, paintedMinutesOf, prepareScene, sceneOf, sceneRun, scenesOf, type SceneState } from "@shared/episode-make.ts";
import { changeAll, changeEpisode, type EpisodeOp, newEpisode } from "@shared/episode-ops.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";
import { estimateOf } from "@shared/estimate.ts";

const USAGE = `avs episode import <id> <dir> --series <id>       an episode from PLAN.md and SCENE-<n>.md
avs episode new <id> --series <id> [--title "<words>"]
                                                  an empty one
avs episode plan <id> <PLAN.md | SCENE-<n>.md>    the scenes, or one scene's shots, from a table written since
avs episode show [<id>] [--scene <n>] [--json]    its scenes, and which are made; one scene's shots, and what its last run used again
avs episode check <id> [--scene <n>]              what is wrong with the plan, and with the scenes that are made
avs episode say <id> "<words>"                    anything the chat understands: "scene 7 shot 2 feeling sad 2", "paint scene 7 shot 2 again"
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
    if (["--yes", "--all", "--anyway", "--json"].includes(w)) flags[w.slice(2)] = "yes";
    else if (w.startsWith("--")) flags[w.slice(2)] = rest[++i] ?? "";
    else words.push(w);
  }
  const refuse = (says: string): Said => ({ code: 2, out: `${says}\n` });
  const [id = "", ...more] = words;
  if (verb === "show" && id === "") return { code: 0, out: `${episodeIds(o.root).join("\n") || "no episodes yet"}\n` };
  if (id === "" || !["import", "new", "plan", "show", "check", "say", "edit", "approve", "make", "join"].includes(verb ?? "")) return { code: 2, out: USAGE };
  try {
    if (verb === "import") {
      if (episodeIds(o.root).includes(id)) return refuse(`${id} is there already: change it with \`avs episode edit\`, or give this one another name`);
      if (more[0] === undefined || !existsSync(more[0]) || flags["series"] === undefined) return { code: 2, out: USAGE };
      const { episode, problems } = episodeFromTables(id, flags["series"], more[0], o.seriesRoot);
      saveEpisode(episode, o.root);
      return { code: 0, out: [`${id}: ${episode.scenes.length} scenes, ${episode.scenes.reduce((n, s) => n + s.shots.length, 0)} shots`, ...problems.map((p) => `  ! ${p}`), ""].join("\n") };
    }
    if (verb === "new") {
      const made = newEpisode({ id, series: flags["series"] ?? "", title: flags["title"] }, o.root, o.seriesRoot);
      return made.ok ? { code: 0, out: `${id} is there: its scenes come from \`avs episode plan ${id} PLAN.md\`, its pictures go into episodes/${id}/pictures/\n` } : refuse(made.message);
    }
    const e = loadEpisode(id, o.root), profile = flags["profile"] ?? EPISODE_PROFILE;
    if (flags["scene"] !== undefined) sceneOf(e, Number(flags["scene"]));
    const manifest = o.dbPath ?? MANIFEST;
    mkdirSync(dirname(manifest), { recursive: true }); // a new clone has made nothing yet
    if (verb === "plan") {
      const file = more[0] ?? "";
      if (!existsSync(file)) return refuse(`there is no file ${file}`);
      const n = /^SCENE-(\d+)/iu.exec(basename(file))?.[1];
      return await say(`${n === undefined ? "plan" : `scene ${n}`}\n${readFileSync(file, "utf8")}`, e, args, o);
    }
    if (verb === "say") return await say(more.join(" "), e, args, o);
    if (verb === "edit") {
      let ops: unknown;
      try { ops = JSON.parse(more[0] ?? ""); } catch { return refuse(`the change is not JSON, e.g. '[{"op":"shot","scene":7,"shot":"02","set":{"line":"..."}}]'`); }
      const done = changeEpisode(id, ops, o.root);
      return done.ok ? { code: 0, out: `${done.described.join("\n")}\n` } : refuse(done.message);
    }
    if (verb === "approve") return approve(e, flags["all"] === undefined ? more : undefined, o);
    const db = createDb(manifest);
    if (verb === "check") {
      const found = scenesOf(db, e, profile, o).filter((s) => flags["scene"] === undefined || s.n === Number(flags["scene"])).flatMap((s) => [
        ...s.problems.map((p) => ({ bad: p.level === "stop", says: `${p.level === "stop" ? "STOP" : "look"}  ${p.what.startsWith("scene ") ? "" : `scene ${s.n}, `}${p.what}` })),
        ...(s.film?.findings ?? []).map((f) => ({ bad: f.level === "wrong", says: `${f.level === "wrong" ? "WRONG" : "look"}  scene ${s.n}, the film at ${(f.atMs / 1000).toFixed(1)} s: ${f.what}` })),
      ]);
      return { code: found.some((f) => f.bad) ? 1 : 0, out: `${found.map((f) => f.says).join("\n") || "nothing is wrong"}\n` };
    }
    const scenes = scenesOf(db, e, profile, o);
    if (verb === "show") {
      const one = scenes.find((s) => s.n === Number(flags["scene"]));
      if (flags["json"] !== undefined) return { code: 0, out: `${JSON.stringify({ ...e, scenes: scenes.filter((s) => one === undefined || s === one).map((s) => ({ ...sceneOf(e, s.n), ...s })) }, null, 2)}\n` };
      if (one !== undefined) return { code: 0, out: `${[sceneLine(one), ...sceneOf(e, one.n).shots.map(shotLine), ...one.problems.map((p) => `  ${p.level}: ${p.what}`), ...usedAgain(db, one.runId)].join("\n")}\n` };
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

const shotLine = (s: EpisodeShot): string =>
  `    ${s.id}  ${s.kind.padEnd(5)} ${s.picture}${s.line === undefined ? `: ${s.moves}` : `, ${[s.voice, s.emotion, s.intensity].filter((x) => x !== undefined).join(" ")}: ${s.line}`}${s.take === undefined ? "" : ` (take ${s.take})`}`;
/** What a scene's last run took from earlier ones, step by step. */
const usedAgain = (db: Db, runId: string | undefined): string[] => (runId === undefined ? [] : [`  its last run, ${runId}:`,
  ...db.select().from(stageRuns).where(eq(stageRuns.runId, runId)).orderBy(asc(stageRuns.seq)).all().map((r) => `    ${r.stage.padEnd(8)} ${r.reused} used again, ${r.produced} made`)]);

/** Words the chat understands, done here: a plan is changed by the same ops, and making and joining are this command's own. */
async function say(words: string, e: Episode, args: ReadonlyArray<string>, o: Parameters<typeof episodeCommand>[1]): Promise<Said> {
  const said = episodeSaid(words, e), at = args.indexOf("--profile");
  const again = async (verb: string, ...more: string[]) => await episodeCommand([verb, e.id, ...more, ...["--yes"].filter((f) => args.includes(f)), ...(at < 0 ? [] : args.slice(at, at + 2))], o);
  const scene = (n: number | undefined) => (n === undefined ? [] : ["--scene", String(n)]);
  switch (said?.kind) {
    case undefined: return { code: 2, out: `that is not a change to an episode, e.g. avs episode say ${e.id} "scene 7 shot 2 feeling sad 2"\n` };
    case "ops": {
      const done = changeAll(e.id, said.ops, o.root);
      return done.ok ? { code: 0, out: `${[...done.described, ...(said.notes ?? []).map((n) => `  ! ${n}`)].join("\n")}\n` } : { code: 2, out: `${done.message}\n` };
    }
    case "make": return await again("make", ...scene(said.scene ?? nextScene(scenesOf(createDb(o.dbPath ?? MANIFEST), e, at < 0 ? EPISODE_PROFILE : args[at + 1] ?? "", o))?.n));
    case "join": return await again("join", ...(said.anyway ? ["--anyway"] : []));
    case "show": return await again("show", ...scene(said.scene));
    case "approve": return approve(e, said.picture === undefined ? [...new Set(sceneOf(e, said.scene!).shots.map((s) => s.picture))] : [said.picture], o);
  }
}

function approve(e: Episode, names: ReadonlyArray<string> | undefined, o: EpisodePlaces): Said {
  const pictures = picturesOf(e, o.root, o.seriesRoot);
  const used = [...new Set(e.scenes.flatMap((s) => s.shots.map((x) => x.picture)))];
  const wanted = names ?? used.filter((n) => pictures[n] !== undefined);
  const gone = wanted.find((n) => pictures[n] === undefined);
  if (gone !== undefined || wanted.length === 0) return { code: 2, out: `${gone === undefined ? "say which pictures, or --all" : `there is no picture called ${gone}`}\n` };
  const ops: EpisodeOp[] = wanted.map((picture) => ({ op: "approve", picture, hash: hashOf(pictures[picture]!) }));
  const done = changeAll(e.id, ops, o.root);
  if (!done.ok) return { code: 2, out: `${done.message}\n` };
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
