import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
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
