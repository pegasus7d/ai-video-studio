import { parseFlags } from "@cli/flags.ts";
import { loadChannel } from "@shared/channel/channel.ts";
import { finishedEpisodes, openEpisode } from "@shared/channel/episode-folder.ts";
import { readTime, sayTime } from "@shared/channel/publish-text.ts";
import { type FindFaces } from "@shared/shorts/faces.ts";
import { type Made, makeShort } from "@shared/shorts/make-short.ts";
import type { Heard } from "@shared/shorts/moments.ts";
import { proposeShorts } from "@shared/shorts/propose.ts";
import { changeShort, lengthOf, loadShorts, saveShorts, type Short, SHORT_IDS, ShortsFile, shortsDir } from "@shared/shorts/shorts-file.ts";
import { probeFile } from "@shared/video-probe.ts";

const USAGE = `avs shorts                                      the episodes there are, and what is made of each
avs shorts plan <episode> [--again]              three moments: the hook, the riddle without its answer, the funniest scene
avs shorts edit <episode> <hook|riddle|funny> [--from 4:32 --to 5:05] [--parts 7:10-7:35,8:14-8:28] [--title <words>] [--end <words>]
                [--at 4:40 --x 960 [--width 608]]   frame the shot on screen at that time by hand
avs shorts edit <episode> --link <url>           the full episode's address, for the descriptions
avs shorts make <episode> [<hook|riddle|funny>] [--force]   1080x1920, checked; nothing new is generated
  <episode> is a folder's name among the channel's episodes (channel.yaml), or a path to one
`;
export interface Said { readonly code: number; readonly out: string }
export interface ShortsDeps { readonly channel?: string; readonly hear?: () => Promise<Heard[]>; readonly find?: FindFaces; readonly say?: (line: string) => void }

export const sayShort = (s: Short): string => [`${s.id.padEnd(7)}${lengthOf(s).toFixed(1).padStart(5)} s   ${s.parts.map((p) => `${sayTime(p.from * 1000)}-${sayTime(p.to * 1000)}`).join(" + ")}   ${s.title.replace(/\n/gu, " ")}`,
  ...(s.note === undefined ? [] : [`        ! ${s.note}`])].join("\n");
const sayMade = (m: Made): string => `${m.problems.length === 0 ? "ok  " : "LOOK"} ${m.id}: ${m.seconds.toFixed(1)} s, ${m.width}x${m.height}, ${m.lufs.toFixed(1)} LUFS, peak ${m.peakDb.toFixed(1)} dB, a face in ${m.faces.kept} of ${m.faces.of} seconds${m.problems.map((p) => `\n     ! ${p}`).join("")}`;

/** A time as somebody writes it, in seconds; a mistyped one is refused, never taken for 0. */
function at(text: string): number {
  const ms = readTime(text);
  if (ms === undefined) throw new Error(`"${text}" is not a time, e.g. 4:32.5`);
  return ms / 1000;
}
function partsOf(f: Record<string, string>, was: Short["parts"]): Short["parts"] | undefined {
  if (f["parts"] !== undefined) return f["parts"].split(",").map((p) => { const [from = "", to = ""] = p.split("-"); return { from: at(from), to: at(to) }; });
  if (f["from"] === undefined && f["to"] === undefined) return undefined;
  if (was.length > 1) throw new Error("this Short has several parts: give them all with --parts");
  return [{ from: f["from"] === undefined ? was[0]!.from : at(f["from"]), to: f["to"] === undefined ? was[0]!.to : at(f["to"]) }];
}

/** `avs shorts` (ADR 0057), on the code the Shorts page uses. */
export async function shortsCommand(args: ReadonlyArray<string>, o: ShortsDeps = {}): Promise<Said> {
  const [verb, id, third] = args, f = parseFlags(args), channel = loadChannel(o.channel);
  const which = third === undefined || third.startsWith("--") ? undefined : third;
  if (verb === undefined || verb === "list") {
    const rows = finishedEpisodes(channel.episodes).map((x) => { const e = openEpisode(x, channel.episodes); return `${x}  ${e.text.title}\n${(loadShorts(e)?.shorts ?? []).map((s) => `  ${sayShort(s)}`).join("\n") || "  no Shorts planned"}`; });
    return { code: 0, out: `${rows.join("\n") || `no finished episode in ${channel.episodes}`}\n` };
  }
  if (!["plan", "edit", "make"].includes(verb) || id === undefined || id.startsWith("--")) return { code: verb === "--help" ? 0 : 2, out: USAGE };
  if (which !== undefined && !(SHORT_IDS as readonly string[]).includes(which)) return { code: 2, out: `"${which}" is not a Short: ${SHORT_IDS.join(", ")}\n` };
  const say = o.say ?? ((l: string) => process.stderr.write(`${l}\n`));
  try {
    const e = openEpisode(id, channel.episodes, { paths: true });
    if (verb === "plan") {
      const file = await proposeShorts(e, channel, { again: f["again"] !== undefined, say, ...(o.hear === undefined ? {} : { hear: o.hear }) });
      return { code: 0, out: `${file.shorts.map(sayShort).join("\n")}\n\nChange one with \`avs shorts edit\`, then \`avs shorts make ${id}\`.\n` };
    }
    const file = loadShorts(e);
    if (file === undefined) return { code: 2, out: `plan them first: avs shorts plan ${id}\n` };
    if (verb === "edit") {
      if (f["link"] !== undefined) {
        const linked = ShortsFile.safeParse({ ...file, link: f["link"] });
        if (!linked.success) return { code: 2, out: `"${f["link"]}" is not an https address\n` };
        saveShorts(e, linked.data);
        if (which === undefined) return { code: 0, out: `the Shorts of ${e.id} link to ${f["link"]}\n` };
      }
      const was = file.shorts.find((s) => s.id === which);
      if (was === undefined) return { code: 2, out: USAGE };
      const time = f["at"] === undefined ? undefined : at(f["at"]);
      const framing = time === undefined ? undefined : [...was.framing.filter((x) => Math.abs(x.at - time) > 0.5), { at: time, x: Number(f["x"]), width: Number(f["width"] ?? 608) }];
      const done = changeShort(e, was.id, { title: f["title"]?.replace(/\\n/gu, "\n"), end: f["end"]?.replace(/\\n/gu, "\n"), parts: partsOf(f, was.parts), framing }, (await probeFile(e.film)).durationMs / 1000);
      return done.ok ? { code: 0, out: `${sayShort(done.short)}\n` } : { code: 2, out: `${done.says}\n` };
    }
    const made: Made[] = [];
    for (const s of file.shorts.filter((x) => which === undefined || x.id === which)) made.push(await makeShort(e, s, channel, { say, force: f["force"] !== undefined, ...(o.find === undefined ? {} : { find: o.find }) }));
    return { code: made.some((m) => m.problems.length > 0) ? 1 : 0, out: `${made.map(sayMade).join("\n")}\nin ${shortsDir(e)}, with the words for YouTube in shorts.md\n` };
  } catch (err) { return { code: 1, out: `${err instanceof Error ? err.message : String(err)}\n` }; }
}
