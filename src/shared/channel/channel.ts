import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

/** The channel the studio publishes to, `channel.yaml` (ADR 0057). `AVS_CHANNEL` names another file. */
export const Channel = z.strictObject({
  name: z.string().min(1),
  episodes: z.string().min(1).default("episodes"),
  language: z.enum(["hi", "en"]).default("hi"),
  category: z.string().regex(/^\d+$/u, "a category is YouTube's number for it, e.g. \"1\"").default("1"),
  logo: z.string().min(1).optional(),
  font: z.string().regex(/^[\p{L}\p{N} -]+$/u, "a font is its family's name").default("Tiro Devanagari Hindi"),
  playlists: z.strictObject({ episodes: z.string().min(1).max(150), shorts: z.string().min(1).max(150) }),
});
export type Channel = z.infer<typeof Channel>;

export function loadChannel(file = process.env["AVS_CHANNEL"] ?? "channel.yaml"): Channel {
  if (!existsSync(file)) throw new Error(`${file} is not there: it says which channel this is and where its episodes are`);
  const read = Channel.safeParse(parse(readFileSync(file, "utf8")));
  if (!read.success) throw new Error(`${file}: ${read.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const place = (p: string): string => resolve(dirname(resolve(file)), p.replace(/^~(?=\/)/u, homedir()));
  return { ...read.data, episodes: place(read.data.episodes), ...(read.data.logo === undefined ? {} : { logo: place(read.data.logo) }) };
}
