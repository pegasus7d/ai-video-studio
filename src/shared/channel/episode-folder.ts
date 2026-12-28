import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { readPlan, type PlanScene } from "@shared/channel/plan-tables.ts";
import { type PublishText, readPublishText } from "@shared/channel/publish-text.ts";

/**
 * A finished episode on disk (ADR 0057): `final/<film>.mp4`, `final/youtube.md`, `final/thumbnail.jpg`, and its plan
 * beside them. What is made from it goes in its `shorts/`; what was published is remembered in `published.json`.
 */
export interface EpisodeFolder {
  readonly id: string; readonly dir: string; readonly film: string; readonly thumbnail?: string;
  readonly text: PublishText; readonly plan: ReadonlyArray<PlanScene>;
}
const NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

/** The film: the one mp4 in `final/`, or the one named after the folder. */
function filmOf(dir: string): string | undefined {
  const final = join(dir, "final");
  const films = existsSync(final) ? readdirSync(final).filter((f) => f.endsWith(".mp4") && !f.startsWith(".")) : [];
  const one = films.length === 1 ? films[0] : films.find((f) => f === `${basename(dir)}.mp4`);
  return one === undefined ? undefined : join(final, one);
}

export const finishedEpisodes = (root: string): string[] =>
  (existsSync(root) ? readdirSync(root).filter((id) => NAME.test(id) && statSync(join(root, id)).isDirectory() && filmOf(join(root, id)) !== undefined).sort() : []);

/** By its name among the channel's episodes. Only a command line may give a path instead (`paths`). */
export function openEpisode(id: string, root: string, o: { paths?: boolean } = {}): EpisodeFolder {
  const dir = o.paths === true && (isAbsolute(id) || id.includes("/")) ? resolve(id) : join(root, id);
  if (dir === join(root, id) && !NAME.test(id)) throw new Error(`"${id}" is not an episode's name`);
  const film = existsSync(dir) ? filmOf(dir) : undefined;
  if (film === undefined) {
    const there = finishedEpisodes(root);
    throw new Error(`${dir} has no finished film (one mp4 in final/)${there.length === 0 ? "" : `; there is ${there.join(", ")}`}`);
  }
  const [md, thumb] = [join(dir, "final", "youtube.md"), ["thumbnail.jpg", "thumbnail.png"].map((f) => join(dir, "final", f)).find((f) => existsSync(f))];
  return {
    id: basename(dir), dir, film, ...(thumb === undefined ? {} : { thumbnail: thumb }),
    text: readPublishText(existsSync(md) ? readFileSync(md, "utf8") : ""), plan: readPlan(dir),
  };
}
