import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseDocument } from "yaml";
import { ownVoice, parseBible, type Series } from "@shared/series.ts";
import { voiceNamed } from "@shared/voice-list.ts";

/**
 * The cast (ADR 0051): who speaks as whom, kept in the series bible. The panel, the chat and `avs cast` all change it
 * with `setCast`, and every film reads it from there.
 */
export const NARRATOR = "Narrator";
/** One change to one row. An empty style takes it away. */
export interface CastOp { readonly who: string; readonly voice?: string | undefined; readonly style?: string | undefined }
export interface CastRow { readonly who: string; readonly voices: { readonly en?: string; readonly hi?: string }; readonly style: string }

const LANGUAGES = { en: "English", hi: "Hindi" } as const;

export const seriesIds = (root = "series"): string[] =>
  (existsSync(root) ? readdirSync(root).filter((id) => existsSync(join(root, id, "series.yaml"))).sort() : []);

/** Every character in the bible's order, then the narrator. */
export function castOf(series: Pick<Series, "characters" | "narrator">): CastRow[] {
  return [...Object.entries(series.characters), [NARRATOR, series.narrator ?? {}] as const].map(([who, c]) => {
    const [en, hi] = [ownVoice(c.voice, "en"), ownVoice(c.voice, "hi")];
    return { who, voices: { ...(en === undefined ? {} : { en }), ...(hi === undefined ? {} : { hi }) }, style: c.voiceStyle ?? "" };
  });
}

export const nobody = (who: string, names: ReadonlyArray<string>): string =>
  `There is nobody called ${who} in the cast. It has ${names.join(", ")} and the narrator.`;

export function setCast(id: string, op: CastOp, root = "series"): { ok: boolean; says: string } {
  if (!seriesIds(root).includes(id)) return { ok: false, says: `There is no series called ${id}.` };
  const file = join(root, id, "series.yaml");
  const text = readFileSync(file, "utf8");
  const rows = castOf(parseBible(text));
  const row = rows.find((r) => r.who.toLowerCase() === op.who.trim().toLowerCase());
  if (row === undefined) return { ok: false, says: nobody(op.who, rows.slice(0, -1).map((r) => r.who)) };
  const voice = op.voice === undefined ? undefined : voiceNamed(op.voice);
  if (op.voice !== undefined && voice === undefined) return { ok: false, says: `There is no voice called ${op.voice}.` };

  const doc = parseDocument(text); // not parse and stringify: the file's comments are its manual
  const at = row.who === NARRATOR ? ["narrator"] : ["characters", row.who];
  if (voice !== undefined) {
    const voices = { ...row.voices, [voice.language]: voice.id };
    doc.setIn([...at, "voice"], Object.keys(voices).length === 1 ? voice.id : doc.createNode(voices, { flow: true }));
  }
  const style = op.style?.trim();
  if (style === "") doc.deleteIn([...at, "voiceStyle"]);
  else if (style !== undefined) doc.setIn([...at, "voiceStyle"], style);
  const next = doc.toString({ lineWidth: 128 });
  parseBible(next);
  writeFileSync(file, next);
  return { ok: true, says: [
    ...(voice === undefined ? [] : [`${row.who} now speaks as ${voice.name}.`]),
    ...(style === undefined ? [] : [`${row.who}'s voice is now ${style === "" ? "as it was recorded" : style}.`]),
  ].join(" ") };
}

/**
 * Why these characters cannot talk in one film, in one line: one has no voice in its language, or two have the same. Asked
 * before a run, and again once the script says who speaks, so nothing is painted first. The narrator may share a voice.
 */
export function castProblem(series: Pick<Series, "characters">, speakers: ReadonlyArray<string>, language: string): string | undefined {
  const had = new Map<string, string>();
  for (const who of new Set(speakers)) {
    const voice = ownVoice(series.characters[who]?.voice, language);
    if (voice === undefined) return `${who} has no ${LANGUAGES[language as "en" | "hi"] ?? language} voice. Choose one in Cast.`;
    const other = had.get(voice);
    if (other !== undefined) return `${other} and ${who} have the same voice (${voiceNamed(voice)?.name ?? voice}). Give one of them another in Cast.`;
    had.set(voice, who);
  }
  return undefined;
}
