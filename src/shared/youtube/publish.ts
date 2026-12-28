import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Channel } from "@shared/channel/channel.ts";
import type { EpisodeFolder } from "@shared/channel/episode-folder.ts";
import { textProblems, withChapters } from "@shared/channel/publish-text.ts";
import { loadShorts, saveShorts, SHORT_IDS, shortFile, shortWords } from "@shared/shorts/shorts-file.ts";
import type { YouTube } from "@shared/youtube/api.ts";
import { addWrite, createWrite, playlists } from "@shared/youtube/playlists.ts";

/** An episode, or one of its Shorts, as it goes to YouTube (ADR 0057). What went is remembered, so that nothing goes twice. */
export const WHAT = ["episode", ...SHORT_IDS] as const;
export type What = (typeof WHAT)[number];
export interface Pack {
  readonly what: What; readonly file: string; readonly title: string; readonly description: string; readonly tags: ReadonlyArray<string>;
  readonly thumbnail?: string; readonly playlist: string; readonly comment?: string;
  /** What YouTube would refuse: it is not sent with one of these. */ readonly problems: ReadonlyArray<string>;
  readonly notes: ReadonlyArray<string>;
}

const Sent = z.object({ videoId: z.string(), at: z.string(), title: z.string(), done: z.array(z.enum(["thumbnail", "playlist"])) });
const Published = z.partialRecord(z.enum(WHAT), Sent);
export type Published = z.infer<typeof Published>;
const recordFile = (e: EpisodeFolder): string => join(e.dir, "published.json");
export const published = (e: EpisodeFolder): Published => (existsSync(recordFile(e)) ? Published.parse(JSON.parse(readFileSync(recordFile(e), "utf8"))) : {});
function remember(e: EpisodeFolder, p: Published): void { writeFileSync(`${recordFile(e)}.new`, JSON.stringify(p, null, 1)); renameSync(`${recordFile(e)}.new`, recordFile(e)); }
export const linkOf = (videoId: string): string => `https://youtu.be/${videoId}`;

const THUMB_BYTES = 2 * 1024 * 1024;
export function packOf(e: EpisodeFolder, what: What, channel: Channel): Pack {
  if (what === "episode") {
    const description = withChapters(e.text), big = e.thumbnail !== undefined && statSync(e.thumbnail).size > THUMB_BYTES;
    return { what, file: e.film, title: e.text.title, description, tags: e.text.tags, playlist: channel.playlists.episodes, ...(e.thumbnail === undefined ? {} : { thumbnail: e.thumbnail }),
      problems: [...textProblems({ ...e.text, description }).filter((p) => !p.startsWith("the chapters")), ...(big ? ["the thumbnail is over 2 MB"] : [])],
      notes: [...textProblems({ ...e.text, description }).filter((p) => p.startsWith("the chapters")), ...(e.thumbnail === undefined ? ["there is no thumbnail in final/: YouTube picks a frame"] : [])] };
  }
  const shorts = loadShorts(e), s = shorts?.shorts.find((x) => x.id === what), file = shortFile(e, what);
  if (shorts === undefined || s === undefined || !existsSync(file)) throw new Error(`the ${what} Short of ${e.id} is not made yet: \`avs shorts make ${e.id}\``);
  const { title, comment, ...words } = shortWords(e, s, shorts.link), tags = e.text.tags;
  // With no link yet, the line that would hold it is left out: its stand-in is for the owner's eyes.
  const description = shorts.link === undefined ? words.description.split("\n")[0]! : words.description;
  return { what, file, title, description, tags, playlist: channel.playlists.shorts, comment, problems: textProblems({ title, description, tags }),
    notes: shorts.link === undefined ? ["the full episode's link is not known: `avs shorts edit <episode> --link <url>`"] : [] };
}

export interface PublishOptions { readonly public?: boolean; readonly again?: boolean; /** Whether YouTube is told that realistic content was made or changed by AI. Not said: not sent. */ readonly altered?: boolean; /** A dry run remembers nothing. */ readonly dry: boolean }
export async function publish(yt: YouTube, e: EpisodeFolder, pack: Pack, channel: Channel, o: PublishOptions): Promise<{ videoId: string; says: string[] }> {
  if (pack.problems.length > 0) throw new Error(`${pack.what} cannot go up: ${pack.problems.join("; ")}`);
  const record = published(e), before = o.again === true ? undefined : record[pack.what], says: string[] = [];
  const privacyStatus = o.public === true ? "public" : "private";
  const keep = (sent: z.infer<typeof Sent>): void => { if (!o.dry) remember(e, { ...published(e), [pack.what]: sent }); };
  let sent = before;
  if (sent === undefined) {
    const got = await yt.send({ method: "POST", path: "/youtube/v3/videos", query: { part: "snippet,status" }, file: pack.file, upload: true, says: `upload "${pack.title}", ${privacyStatus}`,
      body: { snippet: { title: pack.title, description: pack.description, tags: pack.tags, categoryId: channel.category, defaultLanguage: channel.language, defaultAudioLanguage: channel.language },
        status: { privacyStatus, selfDeclaredMadeForKids: false, embeddable: true, publicStatsViewable: true, license: "youtube", ...(o.altered === undefined ? {} : { containsSyntheticMedia: o.altered }) } } });
    if (typeof got["id"] !== "string") throw new Error("YouTube took the file and gave no id: look in Studio before you try again");
    sent = { videoId: got["id"], at: new Date().toISOString(), title: pack.title, done: [] };
    // At once: whatever fails after this, the video is up and must not go up again.
    keep(sent);
    says.push(`${pack.what} is up, ${privacyStatus}: ${linkOf(sent.videoId)}`);
  } else says.push(`${pack.what} is up already (${linkOf(sent.videoId)}): only what is missing is done${o.public === true ? ". Its visibility is not changed: that is done in Studio" : ""}`);
  const { videoId } = sent;

  const step = async (name: "thumbnail" | "playlist", run: () => Promise<string>): Promise<void> => {
    if (sent!.done.includes(name)) return;
    try { says.push(await run()); sent = { ...sent!, done: [...sent!.done, name] }; keep(sent); }
    catch (err) { says.push(`the ${name} was not done: ${err instanceof Error ? err.message : String(err)}. Run the same again to finish`); }
  };
  if (pack.thumbnail !== undefined) await step("thumbnail", async () => {
    await yt.send({ method: "POST", path: "/youtube/v3/thumbnails/set", query: { videoId }, file: pack.thumbnail!, says: "set its thumbnail" });
    return "its thumbnail is set";
  });
  await step("playlist", async () => {
    // Signed out there is nothing to look in: the playlist is named, and nothing is said of whether it exists.
    let id = yt.signedIn ? (await playlists(yt)).find((p) => p.title === pack.playlist)?.id : `(the id of "${pack.playlist}")`;
    const made = id === undefined;
    if (id === undefined) id = String((await yt.send(createWrite({ title: pack.playlist })))["id"]);
    await yt.send(addWrite(id, pack.playlist, videoId));
    return `it is in "${pack.playlist}"${made ? ", which was made and is private" : ""}`;
  });

  const shorts = pack.what === "episode" && !o.dry ? loadShorts(e) : undefined;
  if (shorts !== undefined) saveShorts(e, { ...shorts, link: linkOf(videoId) });
  return { videoId, says };
}
