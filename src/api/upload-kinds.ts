/**
 * What this studio accepts, and what it calls things.
 *
 * Split from `upload-store.ts` at the 200-line cap, on a real seam: this file is
 * pure — no disk, no database — and answers two questions. Is this a file we can
 * use? And what is it safely called? The store answers where the bytes and the
 * row go.
 */
import { basename, extname } from "node:path";

export type UploadKind = "image" | "audio" | "video";

/**
 * What the image stage can read, and what ffmpeg will take.
 *
 * The folder name is given rather than derived: `images` is plural because that is
 * where the image stage already looks (`fixtures/spiderman/images`), and `audio` is
 * not. A rule that appends an "s" produces `audios`, which is both wrong and the
 * kind of detail that only shows up as a file nothing reads.
 *
 * Video is accepted and stored, and nothing consumes it yet — supplied clips are a
 * stage that does not exist. That is deliberate: a file you cannot attach is a file
 * you cannot build against, and ADR 0014 rules out GENERATING video locally, not
 * using a clip someone already has.
 */
export const KINDS: Record<UploadKind, { dir: string; exts: ReadonlySet<string> }> = {
  image: { dir: "images", exts: new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]) },
  audio: { dir: "audio", exts: new Set([".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"]) },
  video: { dir: "video", exts: new Set([".mp4", ".mov", ".m4v", ".webm"]) },
};

export const EVERY_KIND = Object.keys(KINDS) as UploadKind[];

export function kindOf(name: string): UploadKind | undefined {
  const ext = extname(name).toLowerCase();
  return EVERY_KIND.find((kind) => KINDS[kind].exts.has(ext));
}

/**
 * A filename safe to write, with its WORDS intact.
 *
 * The stem is not cosmetic: the image stage matches a beat to a photograph by the
 * words in the filename, so `peter-parker.jpg` is the whole reason a beat about
 * Peter gets that face. Renaming an upload to a hash would silently delete the
 * feature, which is why this sanitises rather than replaces.
 */
export function safeName(name: string): string {
  const flat = name.replace(/^[./]+/u, "").replace(/[/\\]+/gu, "-");
  const ext = extname(flat).toLowerCase();
  const stem = basename(flat, extname(flat))
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return `${stem === "" ? "file" : stem}${ext}`;
}

/**
 * A thread id is not a filename: `thr_mxc62a1h` keeps its underscore, which
 * `safeName` would turn into a hyphen and so point two ids at one directory.
 */
export const safeId = (id: string): string => {
  const flat = id.toLowerCase().replace(/[^a-z0-9_-]+/gu, "-");
  return flat === "" ? "unknown" : flat;
};
