import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { FEELING } from "@shared/feeling.ts";
import { loadSeries } from "@shared/series.ts";
import { languageOfVoice } from "@shared/voices.ts";

/**
 * An episode (ADR 0056): a film of a series planned scene by scene, `episodes/<id>/episode.yaml`. The chat, the hand and
 * `avs episode` change it through `episode-ops.ts`; each scene is then made as a film of its own, and the scenes are joined.
 */
export const EPISODES_DIR = "episodes";
const text = z.string().trim().min(1).max(600);
/** A picture is a file's name without its ending, never a path. */
const Picture = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u, "a picture is a name, as in its file's, e.g. vikram-face");

export const EpisodeShot = z.strictObject({
  /** "04", and "04a" for one put in after it: a shot's number is part of what it is kept by, so the others keep theirs. */
  id: z.string().regex(/^\d\d[a-i]?$/u, "a shot is two digits, e.g. 04 or 04a"),
  /** TALK: H3, the lips move to our recording. ACT: H3, nobody speaks. STILL: a slow move over the picture, free. */
  kind: z.enum(["TALK", "ACT", "STILL"]),
  picture: Picture,
  /** What moves, or how the picture is moved over. */
  moves: text,
  voice: z.string().refine((v) => languageOfVoice(v) !== undefined, { error: (i) => `${String(i.input)} is not a voice there is (e.g. Bob, Arjun, Asha)` }).optional(),
  ...FEELING,
  line: text.optional(),
  /** The words a scene turns on: a take in which they are not heard is not used. */
  keys: z.array(z.string().min(1)).max(4).default([]),
  /** For a shot without a line. */
  seconds: z.number().min(1).max(30).optional(),
  /** Another go at painting it, when the one there is wrong. Its recording and every other shot stay. */
  take: z.number().int().min(2).max(50).optional(),
  sounds: z.array(z.string().trim().min(1).max(200)).max(8).default([]),
});
export type EpisodeShot = z.infer<typeof EpisodeShot>;

export const PARTS = ["story", "riddle", "answer", "end"] as const;
export const EpisodeScene = z.strictObject({
  n: z.number().int().min(1).max(99),
  name: text,
  /** Where in the film it goes: the story, then the riddle, the viewer's answer, the end screen. */
  part: z.enum(PARTS).default("story"),
  time: z.string().max(60).default(""), place: z.string().max(200).default(""), who: z.array(z.string().min(1)).default([]),
  happens: z.string().max(2000).default(""), mood: z.string().max(200).default(""),
  /** Sounds that lie under the whole scene, so that it is never silent. */
  bed: z.array(z.string().trim().min(1).max(200)).max(4).default([]),
  shots: z.array(EpisodeShot).default([]),
});
export type EpisodeScene = z.infer<typeof EpisodeScene>;

export const Episode = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u, "an episode's name is lower-case letters, digits and dashes"),
  title: text, series: z.string().min(1), language: z.enum(["en", "hi"]).default("hi"),
  /** Who is in it: their voice, how they look in words H3 is told, and their approved close-up. */
  people: z.record(z.string().min(1), z.strictObject({ voice: EpisodeShot.shape.voice, look: text.optional(), picture: Picture.optional() })).default({}),
  /** Cut from a scene that is made, never made itself. */
  hook: z.strictObject({ scene: z.number().int(), shots: z.array(EpisodeShot.shape.id).min(1) }).optional(),
  /** Files in the episode's folder. The intro is the series' own (ADR 0052). */
  titleCard: z.string().min(1).optional(), endScreen: z.string().min(1).optional(),
  /** More folders to find pictures in, after the episode's own `pictures/`. */
  pictures: z.array(z.string().min(1)).default([]),
  /** Pictures somebody looked at beside the approved close-ups, by content: changed bytes are a new picture. */
  approved: z.record(z.string(), z.string()).default({}),
  scenes: z.array(EpisodeScene).default([]),
}).superRefine((e, ctx) => {
  const wrong = (message: string) => { ctx.addIssue({ code: "custom", message }); };
  for (const [i, s] of e.scenes.entries()) {
    const before = e.scenes[i - 1];
    if (before !== undefined && before.n >= s.n) wrong(`scene ${s.n} comes after scene ${before.n}: the scenes go in the order of their numbers`);
    if (before !== undefined && PARTS.indexOf(before.part) > PARTS.indexOf(s.part)) wrong(`scene ${s.n} is the ${s.part} and comes after the ${before.part}: the order is ${PARTS.join(", ")}`);
    if (new Set(s.shots.map((x) => x.id)).size !== s.shots.length) wrong(`scene ${s.n} has two shots with one number`);
    for (const x of s.shots) if (x.kind === "TALK" && (x.line === undefined || x.voice === undefined)) wrong(`scene ${s.n}, shot ${x.id}: a TALK shot needs a voice and a line`);
      else if (x.line !== undefined && x.voice === undefined) wrong(`scene ${s.n}, shot ${x.id}: a line needs a voice`);
      else if (x.kind === "ACT" && x.line !== undefined) wrong(`scene ${s.n}, shot ${x.id}: nobody speaks in an ACT shot; make it TALK, or STILL for a line heard over it`);
  }
  if (e.hook === undefined) return;
  const from = e.scenes.find((s) => s.n === e.hook!.scene);
  const gone = e.hook.shots.find((id) => from?.shots.some((x) => x.id === id) !== true);
  if (gone !== undefined) wrong(`the hook is cut from scene ${e.hook.scene}, shot ${gone}, which is not in the episode`);
});
export type Episode = z.infer<typeof Episode>;

export const said = (e: z.ZodError): string => e.issues.map((i) => (i.path.length === 0 ? i.message : `${i.path.join(".")}: ${i.message}`)).slice(0, 3).join("; ");
export const episodeDir = (id: string, root = EPISODES_DIR): string => join(root, id);
const fileOf = (id: string, root: string): string => join(episodeDir(id, root), "episode.yaml");
export const episodeIds = (root = EPISODES_DIR): string[] => (existsSync(root) ? readdirSync(root).filter((id) => existsSync(fileOf(id, root))).sort() : []);

export function loadEpisode(id: string, root = EPISODES_DIR): Episode {
  // The name becomes a path, and it can come from a request.
  if (!episodeIds(root).includes(id)) throw new Error(`there is no episode "${id}"${episodeIds(root).length === 0 ? "" : `; there is ${episodeIds(root).join(", ")}`}`);
  const read = Episode.safeParse(parse(readFileSync(fileOf(id, root), "utf8")));
  if (!read.success) throw new Error(`${fileOf(id, root)}: ${said(read.error)}`);
  return read.data;
}

export function saveEpisode(episode: Episode, root = EPISODES_DIR): void {
  mkdirSync(join(episodeDir(episode.id, root), "pictures"), { recursive: true });
  writeFileSync(fileOf(episode.id, root), stringify(episode));
}

/** A shot's number in its film. Ten apart, so that one put in between moves no other: the number is in the seed and the name of what is made. */
export const shotIndex = (id: string): number => Number(id.slice(0, 2)) * 10 + (id.length > 2 ? id.charCodeAt(2) - 96 : 0);

const PICTURE = new Set([".png", ".jpg", ".jpeg", ".webp"]);
/** Every picture the episode can use, by name: its own first, then its other folders', then the series'. */
export function picturesOf(e: Episode, root = EPISODES_DIR, seriesRoot = "series"): Record<string, string> {
  const own = episodeDir(e.id, root);
  const found: Record<string, string> = {};
  for (const dir of [join(own, "pictures"), ...e.pictures.map((p) => resolve(own, p)), join(seriesRoot, e.series)]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).sort()) if (PICTURE.has(extname(f).toLowerCase())) found[basename(f, extname(f))] ??= resolve(dir, f);
  }
  return found;
}
export const hashOf = (path: string): string => hashBytes(readFileSync(path)).slice(0, 16);

/** Who a voice belongs to: this episode's people, then the series'. */
export function speakerOf(e: Episode, voice: string, seriesRoot = "series"): string {
  const own = Object.entries(e.people).find(([, p]) => p.voice === voice)?.[0];
  if (own !== undefined) return own;
  const cast = existsSync(join(seriesRoot, e.series, "series.yaml")) ? loadSeries(e.series, seriesRoot).characters : {};
  return Object.entries(cast).find(([, c]) => (typeof c.voice === "object" ? Object.values(c.voice) : [c.voice]).includes(voice))?.[0] ?? voice;
}
