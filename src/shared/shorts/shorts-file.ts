import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { EpisodeFolder } from "@shared/channel/episode-folder.ts";

/**
 * The Shorts of an episode, `shorts/shorts.yaml` (ADR 0057): what each is cut from, and its words. Proposed by
 * `planShorts`, changed by the panel, by `avs shorts edit` or by hand; times are seconds of the finished episode.
 */
export const SHORT_IDS = ["hook", "riddle", "funny"] as const;
/** YouTube shows longer ones too; under a minute is the owner's rule. */
export const MAX_S = 60;
const Part = z.strictObject({ from: z.number().min(0), to: z.number().positive() }).refine((p) => p.to - p.from >= 1, "a part is a second or longer, and ends after it starts");
/** A shot framed by hand: the one on screen at `at`, seen through a window `width` pixels wide centred on `x`. */
const Framing = z.strictObject({ at: z.number().min(0), x: z.number().min(0), width: z.number().min(200) });
const Words = z.string().trim().min(1).max(80), Parts = z.array(Part).min(1).max(8);
/** What the page may change; `changeShort` checks the whole Short after it. */
export const ShortEdit = z.strictObject({ title: Words.optional(), end: Words.optional(), parts: Parts.optional() });
export const Short = z.strictObject({
  id: z.enum(SHORT_IDS), title: Words, end: Words,
  parts: Parts, framing: z.array(Framing).max(60).default([]),
  /** What the planner could not be sure of. */
  note: z.string().max(300).optional(),
}).refine((s) => lengthOf(s) < MAX_S, { error: (i) => `it is ${lengthOf(i.input as { parts: Array<{ from: number; to: number }> }).toFixed(1)} s; a Short here is under ${MAX_S} s` });
export type Short = z.infer<typeof Short>;
export const lengthOf = (s: { parts: ReadonlyArray<{ from: number; to: number }> }): number => s.parts.reduce((n, p) => n + p.to - p.from, 0);

export const ShortsFile = z.strictObject({ link: z.url({ protocol: /^https$/u }).optional(), shorts: z.array(Short).max(3) });
export type ShortsFile = z.infer<typeof ShortsFile>;

export const shortsDir = (e: EpisodeFolder): string => join(e.dir, "shorts");
export const shortFile = (e: EpisodeFolder, id: Short["id"]): string => join(shortsDir(e), `short-${SHORT_IDS.indexOf(id) + 1}-${id}.mp4`);
const said = (e: z.ZodError): string => e.issues.map((i) => `${i.path.join(".")}${i.path.length === 0 ? "" : ": "}${i.message}`).slice(0, 3).join("; ");

export function loadShorts(e: EpisodeFolder): ShortsFile | undefined {
  const file = join(shortsDir(e), "shorts.yaml");
  if (!existsSync(file)) return undefined;
  const read = ShortsFile.safeParse(parse(readFileSync(file, "utf8")));
  if (!read.success) throw new Error(`${file}: ${said(read.error)}`);
  return read.data;
}

export function saveShorts(e: EpisodeFolder, file: ShortsFile): void {
  mkdirSync(shortsDir(e), { recursive: true });
  const to = join(shortsDir(e), "shorts.yaml");
  writeFileSync(`${to}.new`, stringify(file));
  renameSync(`${to}.new`, to);
  writeFileSync(join(shortsDir(e), "shorts.md"), shortsText(e, file));
}

export interface ShortChange { readonly title?: string | undefined; readonly end?: string | undefined; readonly parts?: ReadonlyArray<{ from: number; to: number }> | undefined; readonly framing?: Short["framing"] | undefined }
/** One change to one Short: kept whole, or refused with the reason. */
export function changeShort(e: EpisodeFolder, id: string, change: ShortChange, filmS: number): { ok: true; short: Short } | { ok: false; says: string } {
  const file = loadShorts(e), was = file?.shorts.find((s) => s.id === id);
  if (file === undefined || was === undefined) return { ok: false, says: `there is no ${id} Short yet: plan them first` };
  const given = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
  // The note is about where the planner cut: somebody who cut it again has answered it.
  const next = Short.safeParse({ ...was, ...(change.parts === undefined ? {} : { note: undefined }), ...given });
  if (!next.success) return { ok: false, says: said(next.error) };
  if (next.data.parts.some((p) => p.to > filmS + 0.05)) return { ok: false, says: `the episode is ${filmS.toFixed(1)} s long` };
  saveShorts(e, { ...file, shorts: file.shorts.map((s) => (s.id === id ? next.data : s)) });
  return { ok: true, short: next.data };
}

const line = (s: string): string => s.replace(/\s*\n\s*/gu, " ").trim();
const WORDS = {
  hi: { full: "पूरी कहानी यहाँ देखें", none: "(पूरे एपिसोड का लिंक यहाँ)", pin: { hook: "आगे क्या हुआ? पूरी कहानी यहाँ है 👇", riddle: "आपका जवाब क्या है? कमेंट में लिखिए! पूरी कहानी 👇", funny: "हर हफ़्ते एक नई कहानी। पूरा एपिसोड 👇" } },
  en: { full: "Watch the full story", none: "(the full episode's link goes here)", pin: { hook: "What happened next? The full story 👇", riddle: "What is your answer? Tell us in a comment! The full story 👇", funny: "A new story every week. The full episode 👇" } },
} as const;
export const isHindi = (s: string): boolean => /\p{Script=Devanagari}/u.test(s);

/** The words a Short is published with. The title carries #shorts, and is cut to YouTube's 100 characters before it. */
export function shortWords(e: EpisodeFolder, s: Short, link: string | undefined): { title: string; description: string; comment: string } {
  const w = WORDS[isHindi(e.text.title + s.title) ? "hi" : "en"], tags = ` #shorts${isHindi(e.text.title) && /बेताल/u.test(e.text.title) ? " #विक्रमबेताल" : ""}`;
  const name = [...line(s.title)].slice(0, 100 - [...tags].length).join("");
  const about = line(e.text.title.split("|").slice(0, 2).join("|"));
  return { title: `${name}${tags}`, description: `${about === "" ? line(s.title) : about}\n${w.full}: ${link ?? w.none}`, comment: `${w.pin[s.id]} ${link ?? w.none}` };
}

export const shortsText = (e: EpisodeFolder, file: ShortsFile): string => ["# Shorts", ...file.shorts.map((s) => {
  const w = shortWords(e, s, file.link);
  return `## ${s.id}\n\n**Title:** ${w.title}\n\n**Description:**\n${w.description}\n\n**Pinned comment:** ${w.comment}`;
})].join("\n\n") + "\n";
