import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { hashBytes, hashJson } from "@core/hash.ts";

/**
 * Sound effects (ADR 0055): the library every film shares (`sounds/library.yaml`), and what one film asks for
 * (`sounds.yaml` in its folder).
 */
export const LIBRARY_DIR = "sounds";
/** In the film's folder. */
export const CUES_FILE = "sounds.yaml";

const LibrarySound = z.strictObject({
  file: z.string().regex(/^[a-z0-9-]+\.flac$/u), what: z.string().min(1),
  /** Lies under a whole shot, over and over; without it, it is heard once. */
  loops: z.boolean().default(false),
  title: z.string().min(1), by: z.string().min(1), source: z.url(),
  /** The one licence let in: free for a monetised film, and nothing owed. */
  licence: z.literal("CC0-1.0"),
});
export type LibrarySound = z.infer<typeof LibrarySound> & { readonly path: string };

export function loadLibrary(dir = LIBRARY_DIR): Readonly<Record<string, LibrarySound>> {
  const sounds = z.record(z.string().regex(/^[a-z][a-z0-9-]*$/u), LibrarySound).parse(parse(readFileSync(join(dir, "library.yaml"), "utf8")));
  return Object.fromEntries(Object.entries(sounds).map(([name, s]) => {
    const path = resolve(dir, s.file);
    if (!existsSync(path)) throw new Error(`${join(dir, "library.yaml")}: ${name} names a file that is not there: ${s.file}`);
    return [name, { ...s, path }];
  }));
}

/** One line of `sounds.yaml`. Shots count from 1, as people count them. */
const Cue = z.strictObject({
  shot: z.union([z.number().int().positive(), z.string().regex(/^[1-9]\d*-[1-9]\d*$/u, 'a shot is a number, or "2-5"')]),
  /** A sound of the library, by name. */
  sound: z.string().min(1).optional(),
  /** Or what to make, in words. */
  make: z.string().trim().min(1).max(300).optional(),
  /** Seconds into the shot. */
  at: z.number().min(0).default(0),
  /** Louder or quieter than its usual place under the voices. */
  gainDb: z.number().min(-40).max(12).default(0),
  /** `make` only. How long, whether it lies under the whole shot, how many times it is heard, and another go at it. */
  seconds: z.number().min(1).max(60).optional(),
  loops: z.boolean().optional(),
  hits: z.number().int().min(1).max(40).optional(),
  take: z.number().int().min(1).max(99).optional(),
}).refine((c) => (c.sound === undefined) !== (c.make === undefined), 'say either "sound", a name of the library, or "make", what to make')
  .refine((c) => c.make !== undefined || [c.seconds, c.loops, c.hits, c.take].every((v) => v === undefined), '"seconds", "loops", "hits" and "take" go with "make"')
  .refine((c) => c.loops !== true || c.hits === undefined, 'a sound that loops has no "hits"');

/** What a sound is, whatever film it is in: two cues with the same one share it. */
export const SoundAsk = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("library"), name: z.string().min(1), hash: z.string().min(1), loops: z.boolean() }),
  z.strictObject({
    from: z.literal("made"), prompt: z.string().min(1), seconds: z.number().positive(), loops: z.boolean(),
    hits: z.number().int().positive().optional(), take: z.number().int().positive(),
  }),
]);
export type SoundAsk = z.infer<typeof SoundAsk>;

/** A cue with its sound looked up. `key` is the sound's work unit; the shots count from 0 here. */
export interface SoundCue { readonly key: string; readonly ask: SoundAsk; readonly first: number; readonly last: number; readonly atMs: number; readonly gainDb: number }

const ONCE_S = 4, LOOP_S = 20;
const slug = (words: string): string => words.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-").replaceAll(/^-|-$/gu, "").slice(0, 32).replace(/-$/u, "");

/** The same sound gets the same key in every film. */
export function soundKey(ask: SoundAsk): string {
  return ask.from === "library" ? `sfx-${ask.name}` : `sfx-${slug(ask.prompt) || "sound"}-${hashJson(ask).slice(0, 8)}`;
}

function askOf(cue: z.infer<typeof Cue>, library: Readonly<Record<string, LibrarySound>>): SoundAsk {
  if (cue.sound === undefined) {
    const loops = cue.loops ?? false;
    return { from: "made", prompt: cue.make!, seconds: cue.seconds ?? (loops ? LOOP_S : ONCE_S), loops, take: cue.take ?? 1, ...(cue.hits === undefined ? {} : { hits: cue.hits }) };
  }
  const own = Object.hasOwn(library, cue.sound) ? library[cue.sound] : undefined;
  if (own === undefined) throw new Error(`"${cue.sound}" is not in the library (it has ${Object.keys(library).join(", ")}); to have it made, write "make: <what it sounds like>"`);
  return { from: "library", name: cue.sound, hash: hashBytes(readFileSync(own.path)), loops: own.loops };
}

/** What the film's folder asks for, in its order; nothing when it has no `sounds.yaml`. */
export function cuesOf(fixtureDir: string, libraryDir = LIBRARY_DIR): SoundCue[] {
  const file = join(fixtureDir, CUES_FILE);
  if (fixtureDir === "" || !existsSync(file)) return [];
  const said = z.array(z.unknown()).safeParse(parse(readFileSync(file, "utf8")) ?? []);
  if (!said.success) throw new Error(`${file}: a list, each line one sound, e.g. "- { shot: 2, sound: owl-hoot, at: 1.5 }"`);
  const library = loadLibrary(libraryDir);
  return said.data.map((line, i) => {
    const at = `${file}, sound ${i + 1}`;
    const cue = Cue.safeParse(line);
    if (!cue.success) throw new Error(`${at}: ${cue.error.issues.map((e) => [e.path.join("."), e.message].filter(Boolean).join(": ")).join("; ")}`);
    let ask: SoundAsk;
    try { ask = askOf(cue.data, library); } catch (err) { throw new Error(`${at}: ${(err as Error).message}`, { cause: err }); }
    const [first, last] = typeof cue.data.shot === "number" ? [cue.data.shot, cue.data.shot] : cue.data.shot.split("-").map(Number) as [number, number];
    if (last < first) throw new Error(`${at}: shots ${cue.data.shot} go backwards`);
    if (last > first && !ask.loops) throw new Error(`${at}: a sound that is heard once has one shot, not ${cue.data.shot}`);
    return { key: soundKey(ask), ask, first: first - 1, last: last - 1, atMs: Math.round(cue.data.at * 1000), gainDb: cue.data.gainDb };
  });
}
