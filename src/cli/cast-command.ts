import { castCheck } from "@cli/cast-check.ts";
import { createDb } from "@core/db/client.ts";
import { MANIFEST } from "@core/tool.ts";
import { voiceSample } from "@api/voice-sample.ts";
import { castOf, castProblem, NARRATOR, seriesIds, setCast } from "@shared/cast.ts";
import { loadSeries } from "@shared/series.ts";
import { voiceNamed } from "@shared/voice-list.ts";

const USAGE = `avs cast list [--series <id>]                    who speaks as whom
avs cast set <who> [<voice>] [--style <words>]    the same change the panel and the chat make
avs cast sample <who> [--language en|hi]          a short line in that voice; prints the file
avs cast check --run <id>                         did each line come out in its character's voice
`;

/** `avs cast` (ADR 0051): the cast from the command line, on the code the panel and the chat use. */
export async function castCommand(args: ReadonlyArray<string>, o: { root?: string; samples?: string; dbPath?: string } = {}): Promise<{ code: number; out: string }> {
  const [verb, ...rest] = args;
  const flags: Record<string, string> = {}, words: string[] = [];
  for (let i = 0; i < rest.length; i++) { if (rest[i]!.startsWith("--")) { flags[rest[i]!.slice(2)] = rest[i + 1] ?? ""; i++; } else words.push(rest[i]!); }
  const refuse = (says: string) => ({ code: 2, out: `${says}\n` });

  if (verb === "check" && flags["run"] !== undefined) {
    const lines = castCheck(createDb(o.dbPath ?? MANIFEST), flags["run"]);
    if (lines.length === 0) return refuse(`run ${flags["run"]} has no line a character says`);
    const bad = lines.filter((l) => !l.ok).length;
    return { code: bad === 0 ? 0 : 1, out: `${lines.map((l) => `${l.ok ? "ok  " : "BAD "} line ${l.line}  ${l.who}  should be ${l.assigned}, was ${l.spoken ?? "not recorded"}`).join("\n")}\n${lines.length - bad} of ${lines.length} lines in the right voice\n` };
  }
  const [who = "", voice] = words;
  const id = flags["series"] ?? seriesIds(o.root).find((s) => castOf(loadSeries(s, o.root)).some((r) => r.who.toLowerCase() === who.toLowerCase())) ?? seriesIds(o.root)[0];
  if (id === undefined || !seriesIds(o.root).includes(id)) return refuse(`there is no series ${id ?? "here"}`);
  if (verb === "list") {
    const out = (flags["series"] === undefined ? seriesIds(o.root) : [id]).map((s) => {
      const series = loadSeries(s, o.root);
      const cell = (l: "en" | "hi", v: string | undefined) => `${l} ${v === undefined ? "-" : `${v} (${voiceNamed(v)?.engine ?? "?"})`}`.padEnd(24);
      const wrong = (["en", "hi"] as const).flatMap((l) => castProblem(series, Object.keys(series.characters), l) ?? []);
      return [s, ...castOf(series).map((r) => `  ${r.who.padEnd(12)} ${cell("en", r.voices.en)} ${cell("hi", r.voices.hi)} ${r.style}`.trimEnd()), ...wrong.map((w) => `  ! ${w}`)].join("\n");
    });
    return { code: 0, out: `${out.join("\n")}\n` };
  }
  if (verb === "set" && who !== "" && (voice !== undefined || flags["style"] !== undefined)) {
    const done = setCast(id, { who, voice, style: flags["style"] }, o.root);
    return done.ok ? { code: 0, out: `${done.says}\n` } : refuse(done.says);
  }
  if (verb === "sample" && who !== "") {
    const row = castOf(loadSeries(id, o.root)).find((r) => r.who.toLowerCase() === who.toLowerCase());
    if (row === undefined) return refuse(`there is nobody called ${who} in ${id}`);
    const own = flags["language"] === "en" ? row.voices.en : flags["language"] === "hi" ? row.voices.hi : row.voices.hi ?? row.voices.en;
    const v = voiceNamed(own ?? (row.who === NARRATOR ? "Ritvik" : ""));
    return v === undefined ? refuse(`${row.who} has no such voice`) : { code: 0, out: `${await voiceSample(v, row.style, o.samples)}\n` };
  }
  return { code: 2, out: USAGE };
}
