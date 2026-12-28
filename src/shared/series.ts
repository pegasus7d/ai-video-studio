import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { hashBytes, hashJson } from "@core/hash.ts";
import { styleWords } from "@shared/voice-style.ts";
import { languageOfVoice } from "@shared/voices.ts";

const Voice = z.string().refine((v) => languageOfVoice(v) !== undefined, { error: (i) => `${String(i.input)} is not a voice there is (e.g. af_bella in English; Vasant, or Bob who shows feeling, in Hindi)` });
const speaking = (language: string) => Voice.refine((v) => languageOfVoice(v) === language, { error: (i) => `${String(i.input)} does not speak "${language}"` }).optional();

/** Who somebody speaks as: a voice of `voice-list.ts`, whose name says its tool, or one for each language; and how it is changed, in words (ADR 0051). */
const SPEAKS = {
  voice: z.union([Voice, z.strictObject({ en: speaking("en"), hi: speaking("hi") })]).optional(),
  voiceStyle: z.string().trim().min(1).max(200).optional(),
};

/** A series bible (ADR 0043): `series/<id>/series.yaml` and the pictures it names. */
const Bible = z.strictObject({
  id: z.string().min(1),
  /** How the whole series looks, in the words of every prompt. */
  style: z.string().min(1),
  characters: z.record(z.string(), z.strictObject({
    picture: z.string().min(1), kind: z.string().min(1), role: z.string().min(1), look: z.string().min(1), ignore: z.string().min(1),
    /** Their other pictures, by what each shows; `face` is their close-up (ADR 0056). */
    pictures: z.record(z.string(), z.string().min(1)).optional(),
    /** The voice they talk in (ADR 0044); a film with a narrator needs none. */
    ...SPEAKS,
  })),
  /**
   * The clip every film of the series opens with, after its hook (ADR 0052): a file beside the bible, made once
   * (`scripts/intro/`) and never by a run. Not part of `hash`: a new intro must not repaint a shot.
   */
  intro: z.string().min(1).optional(),
  /** Who tells the story, in a film that has a narrator; without one, the profile's voice does. */
  narrator: z.strictObject(SPEAKS).optional(),
  places: z.record(z.string(), z.strictObject({
    picture: z.string().min(1), what: z.string().min(1), look: z.string().min(1), layout: z.string().min(1), ignore: z.string().min(1),
  })),
});

/** The bible with its pictures as absolute paths, and a hash of every byte of it. */
export type Series = z.infer<typeof Bible> & { readonly hash: string };

export const parseBible = (text: string): z.infer<typeof Bible> => Bible.parse(parse(text));

export function loadSeries(id: string, root = "series"): Series {
  const dir = resolve(root, id);
  const file = join(dir, "series.yaml");
  if (!existsSync(file)) throw new Error(`no series bible at ${join(root, id)}/series.yaml`);
  const bible = parseBible(readFileSync(file, "utf8"));
  const hashes: string[] = [];
  const found = (name: string): string => {
    const picture = join(dir, name);
    if (!existsSync(picture)) throw new Error(`series ${id} names a picture that is not there: ${name}`);
    hashes.push(hashBytes(readFileSync(picture)));
    return picture;
  };
  for (const entry of [...Object.values(bible.characters), ...Object.values(bible.places)]) entry.picture = found(entry.picture);
  for (const { pictures = {} } of Object.values(bible.characters)) for (const [what, name] of Object.entries(pictures)) pictures[what] = found(name);
  if (bible.intro !== undefined) {
    if (!existsSync(join(dir, bible.intro))) throw new Error(`series ${id} names an intro that is not there: ${bible.intro}`);
    bible.intro = join(dir, bible.intro);
  }
  // Not the absolute paths: another checkout of the same bible is the same bible.
  // The bible is hashed without its `intro:` line, for the same reason the clip's bytes are left out.
  const text = readFileSync(file, "utf8").split("\n").filter((l) => !/^intro:/u.test(l)).join("\n");
  return { ...bible, hash: hashJson({ file: hashBytes(Buffer.from(text)), hashes }) };
}

/** Who speaks Hindi for a character the bible gives no Hindi voice: the narrator the owner picked (ADR 0032). */
const HINDI_DEFAULT = "Ritvik";

/** The voice somebody was given in a language, if any. */
export const ownVoice = (own: z.infer<typeof Bible>["characters"][string]["voice"], language: string): string | undefined =>
  (typeof own === "object" ? own[language as "en" | "hi"] : own !== undefined && languageOfVoice(own) === language ? own : undefined);

/** The narrator's voice in a language, and the words of their style that change the sound; undefined when the bible says neither. */
export function narratorOf(series: Series, language: string): { voice?: string; style?: string } | undefined {
  const [voice, style] = [ownVoice(series.narrator?.voice, language), styleWords(series.narrator?.voiceStyle ?? "")];
  return voice === undefined && style === "" ? undefined : { ...(voice === undefined ? {} : { voice }), ...(style === "" ? {} : { style }) };
}

/** The voice a character talks in, in the film's language: the bible's, because a guess would change between films. */
export function voiceOf(series: Series, name: string, language = "en"): string {
  const voice = ownVoice(series.characters[name]?.voice, language);
  if (voice === undefined && language === "hi") return HINDI_DEFAULT;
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
