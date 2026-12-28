import { z } from "zod";
import { Episode, EpisodeScene, EpisodeShot, EPISODES_DIR, episodeIds, loadEpisode, said, saveEpisode } from "@shared/episode.ts";
import { scenesFromTable } from "@shared/episode-tables.ts";
import { seriesIds } from "@shared/cast.ts";

/**
 * What the chat, the hand and `avs episode edit` can change about an episode (ADR 0056), as typed values, like a recipe's
 * ops: all are checked against the whole plan before the file is written, and one wrong op keeps none.
 */
const n = z.number().int();
const id = z.string().min(1);
/** Any field of what is changed; `null` takes it away. The plan's own schema checks the result. */
const set = z.record(z.string(), z.unknown()).refine((o) => Object.keys(o).length > 0, "say what to change");
export const EpisodeOp = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("episode"), set }),
  z.strictObject({ op: z.literal("scene"), scene: n, set }),
  z.strictObject({ op: z.literal("shot"), scene: n, shot: id, set }),
  z.strictObject({ op: z.literal("add-scene"), n, name: id, part: EpisodeScene.shape.part.unwrap().optional(), place: z.string().optional() }),
  z.strictObject({ op: z.literal("remove-scene"), scene: n }),
  /** After `after`; without it, at the end. */
  z.strictObject({ op: z.literal("add-shot"), scene: n, after: id.optional(), shot: EpisodeShot.omit({ id: true }).partial({ keys: true, sounds: true }) }),
  /** The scene's whole table, as it was pasted. */
  z.strictObject({ op: z.literal("shots"), scene: n, shots: z.array(EpisodeShot).min(1).max(99), bed: EpisodeScene.shape.bed.unwrap().optional() }),
  z.strictObject({ op: z.literal("remove-shot"), scene: n, shot: id }),
  /** Somebody looked at this picture beside the approved close-ups; `hash` says which bytes they saw. */
  z.strictObject({ op: z.literal("approve"), picture: id, hash: id }),
]);
export type EpisodeOp = z.infer<typeof EpisodeOp>;
export type EpisodeFolded = { readonly ok: true; readonly episode: Episode } | { readonly ok: false; readonly message: string };

type Loose = Record<string, unknown>;
type Draft = Loose & { scenes: Array<Loose & { n: number; shots: Array<Loose & { id: string }> }>; approved: Record<string, string> };
const patch = (on: Loose, changes: Loose): void => { for (const [k, v] of Object.entries(changes)) if (v === null) Reflect.deleteProperty(on, k); else on[k] = v; };

/** The next free number after a shot: 05 at the end, 04a in between. */
function freeId(shots: ReadonlyArray<{ id: string }>, at: number): string | undefined {
  const before = shots[at - 1]?.id ?? "00";
  const taken = new Set(shots.map((s) => s.id));
  if (at === shots.length) { const next = Number(before.slice(0, 2)) + 1; return next > 99 ? undefined : String(next).padStart(2, "0"); }
  const from = before.length > 2 ? before.charCodeAt(2) + 1 : 97;
  const free = from > 105 ? undefined : `${before.slice(0, 2)}${String.fromCharCode(from)}`;
  return free === undefined || taken.has(free) ? undefined : free;
}

function apply(e: Draft, op: EpisodeOp): string | undefined {
  const scene = "scene" in op ? e.scenes.find((s) => s.n === op.scene) : undefined;
  if ("scene" in op && scene === undefined) return `there is no scene ${op.scene}; the scenes are ${e.scenes.map((s) => s.n).join(", ") || "none yet"}`;
  const place = "shot" in op && typeof op.shot === "string" ? scene!.shots.findIndex((s) => s.id === op.shot) : 0;
  if (place < 0) return `scene ${scene!.n} has no shot ${(op as { shot: string }).shot}; its shots are ${scene!.shots.map((s) => s.id).join(", ") || "none yet"}`;
  switch (op.op) {
    case "episode": {
      const kept = ["id", "scenes", "approved"].find((k) => k in op.set);
      if (kept !== undefined) return `${kept} is not changed this way`;
      patch(e, op.set); return undefined;
    }
    case "scene": if ("n" in op.set || "shots" in op.set) return "a scene's number and its shots are not changed this way"; patch(scene!, op.set); return undefined;
    case "shot": if ("id" in op.set) return "a shot keeps its number"; patch(scene!.shots[place]!, op.set); return undefined;
    case "add-scene": {
      if (e.scenes.some((s) => s.n === op.n)) return `there is a scene ${op.n} already`;
      e.scenes = [...e.scenes, { n: op.n, name: op.name, ...(op.part === undefined ? {} : { part: op.part }), ...(op.place === undefined ? {} : { place: op.place }), shots: [] }].sort((a, b) => a.n - b.n); return undefined;
    }
    case "remove-scene": e.scenes = e.scenes.filter((s) => s !== scene); return undefined;
    case "remove-shot": scene!.shots.splice(place, 1); return undefined;
    case "add-shot": {
      const { shots } = scene!;
      const at = op.after === undefined ? shots.length : shots.findIndex((s) => s.id === op.after) + 1;
      if (at === 0 && op.after !== undefined) return `scene ${scene!.n} has no shot ${op.after}`;
      const free = freeId(shots, at);
      if (free === undefined) return `there is no number left after shot ${op.after ?? shots.at(-1)?.id}`;
      shots.splice(at, 0, { ...op.shot, id: free }); return undefined;
    }
    case "shots": scene!.shots = op.shots; if (op.bed !== undefined) scene!.bed = op.bed; return undefined;
    case "approve": e.approved[op.picture] = op.hash; return undefined;
  }
}

/** Fold ops onto a plan. The plan given is not changed. */
export function applyEpisodeOps(base: Episode, ops: ReadonlyArray<EpisodeOp>): EpisodeFolded {
  const draft = structuredClone(base) as unknown as Draft;
  for (const op of ops) { const message = apply(draft, op); if (message !== undefined) return { ok: false, message }; }
  const made = Episode.safeParse(draft);
  return made.success ? { ok: true, episode: made.data } : { ok: false, message: said(made.error) };
}

const listed = (o: Loose): string => Object.entries(o).map(([k, v]) => (v === null ? `no ${k}` : `${k} = ${Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)}`)).join("; ");
export function describeEpisodeOp(op: EpisodeOp): string {
  switch (op.op) {
    case "episode": return `the episode: ${listed(op.set)}`;
    case "scene": return `scene ${op.scene}: ${listed(op.set)}`;
    case "shot": return `scene ${op.scene}, shot ${op.shot}: ${listed(op.set)}`;
    case "add-scene": return `a new scene ${op.n}, ${op.name}`;
    case "remove-scene": return `scene ${op.scene} is taken out`;
    case "add-shot": return `scene ${op.scene}: a new shot${op.after === undefined ? " at the end" : ` after ${op.after}`}`;
    case "remove-shot": return `scene ${op.scene}: shot ${op.shot} is taken out`;
    case "shots": return `scene ${op.scene}: ${op.shots.length} shot${op.shots.length === 1 ? "" : "s"} from the table`;
    case "approve": return `the picture ${op.picture} is approved`;
  }
}

export type EpisodeChanged = { readonly ok: true; readonly episode: Episode; readonly described: string[] } | { readonly ok: false; readonly message: string };
/** The one way an episode is changed: checked, then written, or nothing is. */
export function changeEpisode(episodeId: string, raw: unknown, root = EPISODES_DIR): EpisodeChanged {
  const ops = EpisodeOp.array().min(1).max(20).safeParse(raw);
  if (!ops.success) return { ok: false, message: `not a change to an episode: ${said(ops.error)}` };
  try {
    const done = applyEpisodeOps(loadEpisode(episodeId, root), ops.data);
    if (!done.ok) return done;
    saveEpisode(done.episode, root);
    return { ok: true, episode: done.episode, described: ops.data.map(describeEpisodeOp) };
  } catch (err) { return { ok: false, message: err instanceof Error ? err.message : String(err) }; }
}

/** A change of any length: twenty at a time is a guard on what one caller sends, and a long plan is one change all the same. */
export function changeAll(episodeId: string, ops: ReadonlyArray<EpisodeOp>, root = EPISODES_DIR): { ok: true; described: string[] } | { ok: false; message: string } {
  const described: string[] = [];
  for (let i = 0; i < ops.length; i += 20) {
    const done = changeEpisode(episodeId, ops.slice(i, i + 20), root);
    if (!done.ok) return done;
    described.push(...done.described);
  }
  return { ok: true, described };
}

/** A new plan, with its table of scenes or with none yet; what is wrong with it, if anything. */
export function newEpisode(n: { id: string; series: string; title?: string | undefined; table?: string }, root = EPISODES_DIR, seriesRoot = "series"): { ok: true; episode: Episode } | { ok: false; message: string } {
  if (episodeIds(root).includes(n.id)) return { ok: false, message: `There is an episode ${n.id} already.` };
  if (!seriesIds(seriesRoot).includes(n.series)) return { ok: false, message: `There is no series ${n.series}; there is ${seriesIds(seriesRoot).join(", ")}.` };
  const made = Episode.safeParse({ id: n.id, title: n.title ?? n.id, series: n.series, scenes: scenesFromTable(n.table ?? "") });
  if (!made.success) return { ok: false, message: said(made.error) };
  saveEpisode(made.data, root);
  return { ok: true, episode: made.data };
}
