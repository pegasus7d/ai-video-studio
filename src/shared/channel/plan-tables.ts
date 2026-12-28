import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

/**
 * What an episode's plan says of its scenes, for choosing moments (ADR 0057). Read by the tables' headings, from the
 * tables people write (`PLAN.md`, `SCENE-<n>.md`) or from `episode.yaml`. What is not there is left out, never guessed.
 */
export interface PlanLine { readonly voice: string; readonly line: string }
export interface PlanScene { readonly n: number; readonly name: string; readonly about: string; readonly lines: ReadonlyArray<PlanLine> }

const cells = (row: string): string[] => row.trim().replace(/^\||\|$/gu, "").split("|").map((c) => c.trim());
/** The rows of the first table that has every one of these headings, keyed by heading in lower case. */
function table(md: string, headings: ReadonlyArray<RegExp>): Array<Record<string, string>> {
  const rows = md.split("\n");
  const at = rows.findIndex((r, i) => r.trim().startsWith("|") && /^\s*\|[\s:|-]+\|\s*$/u.test(rows[i + 1] ?? "") && headings.every((h) => cells(r).some((c) => h.test(c))));
  if (at < 0) return [];
  const heads = cells(rows[at]!).map((h) => h.toLowerCase());
  const end = rows.findIndex((r, i) => i > at + 1 && !r.trim().startsWith("|"));
  return rows.slice(at + 2, end < 0 ? undefined : end).map((r) => Object.fromEntries(cells(r).map((c, i) => [heads[i] ?? String(i), c])));
}
const under = (row: Record<string, string>, h: RegExp): string => Object.entries(row).find(([k]) => h.test(k))?.[1] ?? "";
const plain = (s: string): string => s.replace(/\*\*/gu, "").replace(/^["“]|["”]$/gu, "").trim();
/** "Bob happy 2" and "Betaal, teasing (2)": the first word is who. */
const who = (s: string): string => /[\p{L}\p{M}]+/u.exec(plain(s))?.[0] ?? "";

const VOICE = /voice|speaks/iu, LINE = /^line/iu;
export function sceneLines(md: string): PlanLine[] {
  return table(md, [VOICE, LINE]).flatMap((r) => {
    const line = plain(under(r, LINE)), voice = who(under(r, VOICE));
    return line === "" || line === "—" || voice === "" ? [] : [{ voice, line }];
  });
}

export function planScenes(md: string, linesOf: (n: number) => PlanLine[]): PlanScene[] {
  return table(md, [/^#$/u, /^scene/iu]).flatMap((r) => {
    const n = Number(under(r, /^#$/u));
    return Number.isInteger(n) ? [{ n, name: plain(under(r, /^scene/iu)), about: [under(r, /happens/iu), under(r, /mood/iu), under(r, /^who/iu)].join(" · "), lines: linesOf(n) }] : [];
  });
}

interface Yaml { scenes?: Array<{ n?: number; name?: string; part?: string; happens?: string; mood?: string; who?: string[]; shots?: Array<{ voice?: string; line?: string }> }> }
export function readPlan(dir: string): PlanScene[] {
  const yaml = join(dir, "episode.yaml"), md = join(dir, "PLAN.md");
  if (existsSync(yaml)) {
    return ((parse(readFileSync(yaml, "utf8")) as Yaml | null)?.scenes ?? []).map((s) => ({
      n: s.n ?? 0, name: s.name ?? "", about: [s.part, s.happens, s.mood, ...(s.who ?? [])].filter((x) => x !== undefined).join(" · "),
      lines: (s.shots ?? []).flatMap((x) => (x.line === undefined ? [] : [{ voice: x.voice ?? "", line: x.line }])),
    }));
  }
  if (!existsSync(md)) return [];
  const files = new Set(readdirSync(dir));
  return planScenes(readFileSync(md, "utf8"), (n) => (files.has(`SCENE-${n}.md`) ? sceneLines(readFileSync(join(dir, `SCENE-${n}.md`), "utf8")) : []));
}
