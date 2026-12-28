import type { Channel } from "@shared/channel/channel.ts";
import type { EpisodeFolder } from "@shared/channel/episode-folder.ts";
import { linkOf, published } from "@shared/youtube/publish.ts";
import { hearEpisode } from "@shared/shorts/hear.ts";
import { type Heard, planShorts } from "@shared/shorts/moments.ts";
import { loadShorts, saveShorts, type ShortsFile } from "@shared/shorts/shorts-file.ts";
import { probeFile } from "@shared/video-probe.ts";

/** Three Shorts for an episode, kept in its folder. A plan that is there is not made again unless asked: it may have been edited. */
export async function proposeShorts(e: EpisodeFolder, channel: Channel, o: { again?: boolean; hear?: () => Promise<Heard[]>; say?: (line: string) => void } = {}): Promise<ShortsFile> {
  const before = loadShorts(e);
  if (before !== undefined && before.shorts.length > 0 && o.again !== true) return before;
  if (e.text.chapters.length < 3) throw new Error(`${e.id} has no chapters to choose from: final/youtube.md needs a "## Chapters" list`);
  o.say?.("listening to the episode (about a minute, once)");
  const words = await (o.hear ?? (() => hearEpisode(e, channel.language)))();
  const { durationMs } = await probeFile(e.film), up = published(e).episode;
  const shorts = planShorts({ durationMs, title: e.text.title, chapters: e.text.chapters, plan: e.plan, words });
  if (shorts.length === 0) throw new Error("no moment was found");
  const link = before?.link ?? (up === undefined ? undefined : linkOf(up.videoId));
  const file: ShortsFile = { ...(link === undefined ? {} : { link }), shorts };
  saveShorts(e, file);
  return file;
}
