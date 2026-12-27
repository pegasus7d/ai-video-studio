import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { hashBytes, hashJson } from "@core/hash.ts";

/** A series bible (ADR 0043): `series/<id>/series.yaml` and the pictures it names. */
const Bible = z.strictObject({
  id: z.string().min(1),
  /** How the whole series looks, in the words of every prompt. */
  style: z.string().min(1),
  characters: z.record(z.string(), z.strictObject({
    picture: z.string().min(1), kind: z.string().min(1), role: z.string().min(1), look: z.string().min(1), ignore: z.string().min(1),
    /** The Kokoro voice they talk in (ADR 0044); a film with a narrator needs none. */
    voice: z.string().regex(/^[abefhijpz][fm]_[a-z]+$/u, "not a Kokoro voice, e.g. af_bella").optional(),
  })),
  places: z.record(z.string(), z.strictObject({
    picture: z.string().min(1), what: z.string().min(1), look: z.string().min(1), layout: z.string().min(1), ignore: z.string().min(1),
  })),
});

/** The bible with its pictures as absolute paths, and a hash of every byte of it. */
export type Series = z.infer<typeof Bible> & { readonly hash: string };

export function loadSeries(id: string, root = "series"): Series {
  const dir = resolve(root, id);
  const file = join(dir, "series.yaml");
  if (!existsSync(file)) throw new Error(`no series bible at ${join(root, id)}/series.yaml`);
  const bible = Bible.parse(parse(readFileSync(file, "utf8")));
  const hashes: string[] = [];
  for (const entry of [...Object.values(bible.characters), ...Object.values(bible.places)]) {
    const picture = join(dir, entry.picture);
    if (!existsSync(picture)) throw new Error(`series ${id} names a picture that is not there: ${entry.picture}`);
    hashes.push(hashBytes(readFileSync(picture)));
    entry.picture = picture;
  }
  // Not the absolute paths: another checkout of the same bible is the same bible.
  return { ...bible, hash: hashJson({ file: hashBytes(readFileSync(file)), hashes }) };
}

/** The voice a character talks in: always the bible's, because a guess would change between films. */
export function voiceOf(series: Series, name: string): string {
  const voice = series.characters[name]?.voice;
  if (voice === undefined) throw new Error(`${name} has no voice: give them one in the series.yaml of ${series.id}, e.g. voice: af_bella`);
  return voice;
}

/** Who and where there is, as the brain is told it. */
export const bibleOf = (s: Series): string => [
  "The characters:", ...Object.entries(s.characters).map(([name, c]) => `- ${name}: ${c.role}. A ${c.kind}.`),
  "", "The places:", ...Object.entries(s.places).map(([name, p]) => `- ${name}: ${p.what}; ${p.layout}.`),
].join("\n");

/** The pictures by content in the store: a finished run must not change with the bible, and a changed face is a new shot. */
export async function storedRefs(refs: readonly string[], artifactsDir: string): Promise<string[]> {
  const dir = join(artifactsDir, "refs");
  await mkdir(dir, { recursive: true });
  return await Promise.all(refs.map(async (from) => {
    const to = join(dir, `${hashBytes(readFileSync(from)).slice(0, 16)}${extname(from)}`);
    if (!existsSync(to)) await copyFile(from, to);
    return to;
  }));
}
