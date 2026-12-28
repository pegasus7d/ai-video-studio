import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Episode, type EpisodeScene, type EpisodeShot, said } from "@shared/episode.ts";
import { EMOTIONS } from "@shared/feeling.ts";
import { loadSeries, ownVoice } from "@shared/series.ts";
import { voiceNamed } from "@shared/voice-list.ts";

/**
 * An episode from the tables people write (ADR 0056): `PLAN.md`, a row a scene, and `SCENE-<n>.md`, a row a shot. Columns
 * are found by their headings. What cannot be read is said, with its scene and shot, and left out; nothing is guessed.
 */
type Row = Readonly<Record<string, string>>;
const bare = (cell: string): string => cell.replaceAll(/\*\*/gu, "").trim();
const empty = (cell: string): boolean => /^[—–-]?$/u.test(cell);

/** The rows of every table in a text, by lower-case heading. */
export function tableRows(md: string): Row[] {
  const rows: Row[] = [];
  let heads: string[] | undefined;
  for (const line of md.split("\n")) {
    if (!line.trimStart().startsWith("|")) { heads = undefined; continue; }
    const cells = line.trim().replace(/^\||\|$/gu, "").split("|").map((c) => c.trim());
    if (heads === undefined) heads = cells.map((c) => bare(c).toLowerCase());
    else if (!cells.every((c) => /^:?-+:?$/u.test(c))) rows.push(Object.fromEntries(heads.map((h, i) => [h, cells[i] ?? ""])));
  }
  return rows;
}
const cellOf = (row: Row, head: RegExp): string => { const key = Object.keys(row).find((h) => head.test(h)); const c = key === undefined ? "" : row[key]!; return empty(c) ? "" : c; };
const listOf = (cell: string): string[] => bare(cell).replace(/\.$/u, "").split(/\s*[,;]\s*/u).filter((s) => !empty(s));

const PART: ReadonlyArray<readonly [RegExp, EpisodeScene["part"]]> = [[/riddle/iu, "riddle"], [/your answer/iu, "answer"], [/\bend (?:screen|card)|teaser/iu, "end"]];
const partOf = (name: string): EpisodeScene["part"] => PART.find(([re]) => re.test(name))?.[1] ?? "story";

function shotOf(row: Row, voices: Readonly<Record<string, string>>, say: (what: string) => void): EpisodeShot | undefined {
  const id = cellOf(row, /^#$/u).padStart(2, "0");
  const at = (what: string) => { say(`shot ${id}: ${what}`); };
  const [seen, how] = [cellOf(row, /picture|^shot/u), cellOf(row, /^voice|who speaks/u)];
  const files = [...seen.matchAll(/([\p{L}\p{N}_-]+)\.(?:png|jpe?g|webp)/gu)].map((m) => m[1]!);
  const [left = "", ...right] = bare(seen).split(/\s*→\s*/u);
  const picture = files[0] ?? /^[\p{L}\p{N}_-]+/u.exec(left)?.[0];
  if (picture === undefined) { at("it names no picture"); return undefined; }
  const moves = (files.length > 0 ? bare(seen).replace(/\s*\([^)]*\)/gu, "") : right.join(", ")).trim();

  // The pictures' own words round a line are taken off, and its key words are the ones in bold.
  const raw = cellOf(row, /^line/u).replaceAll(/^["“”]+|["“”]+$/gu, "");
  const keys = [...raw.matchAll(/\*\*(.+?)\*\*/gu)].map((m) => m[1]!.replaceAll(/[\s,.।!?…]+$/gu, ""));
  const [name = "", feeling, strength] = how.split(/[\s,()]+/u).filter(Boolean);
  const voice = name === "" ? undefined : voiceNamed(name)?.id ?? voices[name];
  if (name !== "" && voice === undefined) at(`${name} is neither a voice nor somebody with one`);
  const [emotion, intensity] = [EMOTIONS.find((e) => e === feeling), Number(strength ?? 0)];
  if (feeling !== undefined && emotion === undefined) at(`"${feeling}" is not a feeling a voice can show; the seven are ${EMOTIONS.join(", ")}`);
  const seconds = Number(/^[\d.]+/u.exec(cellOf(row, /^secs|^seconds/u))?.[0] ?? 0);
  const said = cellOf(row, /^kind/u).toUpperCase();
  const kind = (["TALK", "ACT", "STILL"] as const).find((k) => k === said) ?? (raw === "" ? "STILL" : "TALK");
  return {
    id, kind, picture, moves: moves === "" ? "a slow push" : moves,
    ...(voice === undefined ? {} : { voice }), ...(emotion === undefined ? {} : { emotion }), ...(emotion === undefined || intensity === 0 ? {} : { intensity }),
    ...(raw === "" || voice === undefined ? {} : { line: bare(raw) }), keys, ...(seconds > 0 ? { seconds } : {}), sounds: listOf(cellOf(row, /^sound/u)),
  };
}

/** One scene's file: its shots, its bed, and the voices its heading gives people ("Madansena (Asha)"). */
export function sceneFromTable(md: string, known: Readonly<Record<string, string>> = {}): { shots: EpisodeShot[]; bed: string[]; voices: Record<string, string>; problems: string[] } {
  const voices: Record<string, string> = {};
  const [head = ""] = md.split(/^\|/mu);
  for (const m of head.matchAll(/(\p{Lu}[\p{L}\p{M}]+) \((?:[A-Z][\w ]* )?["“]?(\p{Lu}[\p{L}]+)["”]?\)/gu)) { const v = voiceNamed(m[2]!)?.id; if (v !== undefined) voices[m[1]!] = v; }
  const problems: string[] = [];
  const shots = tableRows(md).filter((r) => /^\d+$/u.test(cellOf(r, /^#$/u))).flatMap((r) => shotOf(r, { ...known, ...voices }, (w) => problems.push(w)) ?? []);
  const bed = /^\*\*Bed[^*]*\*\*\s*(.+)$/mu.exec(md)?.[1];
  return { shots, bed: bed === undefined ? [] : listOf(bed).slice(0, 4).map((b) => b.slice(0, 200)), voices, problems };
}

const planned = (n: number, name: string, row: Row) => ({
  n, name, part: partOf(name), time: cellOf(row, /^time/u), place: cellOf(row, /^place/u), who: listOf(cellOf(row, /^who/u)), happens: bare(cellOf(row, /^what/u)), mood: cellOf(row, /^mood/u),
});
/** A plan's table on its own, as somebody pastes it: its scenes, without shots yet. The hook and the intro are not scenes. */
export const scenesFromTable = (md: string): EpisodeScene[] => tableRows(md).flatMap((r) => {
  const [n, name] = [cellOf(r, /^#$/u), bare(cellOf(r, /^scene/u))];
  return !/^[1-9]\d*$/u.test(n) || name === "" || /^(?:hook|intro)$/iu.test(name) ? [] : [{ ...planned(Number(n), name, r), bed: [], shots: [] }];
});
/** The voices the series gives its characters, for a table that names people. */
export const castVoices = (series: string, seriesRoot = "series"): Record<string, string> =>
  Object.fromEntries(Object.entries(loadSeries(series, seriesRoot).characters).flatMap(([name, c]) => { const v = ownVoice(c.voice, "hi"); return v === undefined ? [] : [[name, v]]; }));

/** The whole folder. The hook's scene names the shots it is cut from; a row with no file of its own and nobody in it (the intro) is not a scene. */
export function episodeFromTables(id: string, series: string, dir: string, seriesRoot = "series"): { episode: Episode; problems: string[] } {
  const file = (name: string): string | undefined => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : undefined);
  const plan = file("PLAN.md") ?? "";
  const rows = new Map(tableRows(plan).flatMap((r) => { const n = cellOf(r, /^#$/u); return /^\d+$/u.test(n) ? [[Number(n), r] as const] : []; }));
  const files = readdirSync(dir).flatMap((f) => { const m = /^SCENE-(\d+)\.md$/u.exec(f); return m === null ? [] : [Number(m[1])]; });
  const cast = castVoices(series, seriesRoot);
  const problems: string[] = [];
  const people: Record<string, { voice: string }> = {};
  let hook: Episode["hook"];
  const scenes = [...new Set([...rows.keys(), ...files])].sort((a, b) => a - b).flatMap((n): EpisodeScene[] => {
    const [row, md] = [rows.get(n) ?? {}, file(`SCENE-${n}.md`)];
    const name = bare(cellOf(row, /^scene/u)) || /scene \d+:\s*([^\n(]+)/iu.exec(md ?? "")?.[1]?.trim() || `Scene ${n}`;
    if (n === 0 || /^hook$/iu.test(name)) {
      const [from, shots] = [/scene (\d+) shots/iu.exec(md ?? "")?.[1], [...(md ?? "").matchAll(/\*\*(\d\d)\*\*/gu)].map((m) => m[1]!)];
      if (from !== undefined && shots.length > 0) hook = { scene: Number(from), shots };
      return [];
    }
    if (md === undefined && /^intro$/iu.test(name)) return [];
    const read = sceneFromTable(md ?? "", cast);
    problems.push(...read.problems.map((p) => `scene ${n}, ${p}`));
    for (const [who, voice] of Object.entries(read.voices)) people[who] ??= { voice };
    return [{ ...planned(n, name, row), bed: read.bed, shots: read.shots }];
  });
  const title = /[“"„]([^"”]+)["”]/u.exec(plan.split("\n")[0] ?? "")?.[1] ?? id;
  const made = Episode.safeParse({ id, title, series, people, ...(hook === undefined ? {} : { hook }), scenes });
  if (!made.success) throw new Error(`the tables in ${dir} do not make an episode: ${said(made.error)}`);
  return { episode: made.data, problems };
}
