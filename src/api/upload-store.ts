import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { uploads } from "@core/db/uploads-schema.ts";

/**
 * Files a person attaches in the chat: bytes on disk, and a row that says so.
 *
 * An attachment is an ENTITY. The folder alone cannot tell you whether a file was
 * attached in a conversation or merely dropped into a directory, and a run that
 * used someone's photograph has to be able to account for it afterwards — ADR
 * 0010's rule, applied to supplied inputs rather than only to machine output. So
 * the `uploads` table is the record and the disk holds the bytes, the same split
 * the manifest already makes for artifacts.
 *
 * In production the bytes would live in S3. `path` is stored relative to the
 * uploads root, which is what makes that a change of root rather than of schema;
 * no abstraction is built for it today, per ADR 0011.
 *
 * Uploads belong to a CONVERSATION, not a run: you attach a face once and every
 * render in that thread uses it. A run then takes its own COPY (`copyUploadsInto`),
 * the same rule `local/folder` follows when it copies images into the artifact
 * store — a finished run must not change meaning because someone tidied up.
 */
export type UploadKind = "image" | "audio" | "video";

export interface Upload {
  readonly name: string;
  readonly kind: UploadKind;
  readonly bytes: number;
}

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
const KINDS: Record<UploadKind, { dir: string; exts: ReadonlySet<string> }> = {
  image: { dir: "images", exts: new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]) },
  audio: { dir: "audio", exts: new Set([".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"]) },
  video: { dir: "video", exts: new Set([".mp4", ".mov", ".m4v", ".webm"]) },
};

const EVERY_KIND = Object.keys(KINDS) as UploadKind[];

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
const safeId = (id: string): string => {
  const flat = id.toLowerCase().replace(/[^a-z0-9_-]+/gu, "-");
  return flat === "" ? "unknown" : flat;
};

const dirFor = (root: string, threadId: string, kind: UploadKind): string =>
  join(resolve(root), safeId(threadId), KINDS[kind].dir);

export async function saveUpload(
  db: Db, root: string, threadId: string, name: string, data: Uint8Array,
): Promise<Upload> {
  const kind = kindOf(name);
  if (kind === undefined) {
    throw new Error(
      `cannot use a ${extname(name).replace(".", "") || "nameless"} file: ` +
        "attach an image (png, jpg, webp, avif), audio (wav, mp3, m4a, aac, flac, ogg) " +
        "or video (mp4, mov, m4v, webm)",
    );
  }
  // An empty file is always a failed upload, and it would reach the pipeline as a
  // corrupt image hours later rather than as an error now.
  if (data.byteLength === 0) throw new Error(`${name} is empty`);

  const dir = dirFor(root, threadId, kind);
  await mkdir(dir, { recursive: true });
  const safe = safeName(name);
  await writeFile(join(dir, safe), data);

  // Replace, because re-attaching the same name is how a person swaps in a better
  // photograph of the same face.
  const row = {
    threadId, name: safe, kind, bytes: data.byteLength,
    path: join(safeId(threadId), KINDS[kind].dir, safe),
    createdAt: new Date(),
  };
  db.insert(uploads).values(row)
    .onConflictDoUpdate({ target: [uploads.threadId, uploads.name], set: row }).run();

  return { name: safe, kind, bytes: data.byteLength };
}

export function uploadsFor(db: Db, threadId: string): Upload[] {
  return db.select().from(uploads).where(eq(uploads.threadId, threadId))
    .orderBy(asc(uploads.createdAt), asc(uploads.name)).all()
    .map((r) => ({ name: r.name, kind: r.kind as UploadKind, bytes: r.bytes }));
}

/** Where one upload lives, or undefined if nothing here could store it. */
export function pathOf(root: string, threadId: string, name: string): string | undefined {
  const kind = kindOf(name);
  if (kind === undefined) return undefined;
  const dir = dirFor(root, threadId, kind);
  const full = resolve(dir, safeName(name));
  // The name arrives from a URL. Without this, `../` walks out of the conversation.
  return full.startsWith(resolve(dir)) ? full : undefined;
}

export function removeUpload(db: Db, root: string, threadId: string, name: string): void {
  const safe = safeName(name);
  const full = pathOf(root, threadId, safe);
  if (full !== undefined) rmSync(full, { force: true });
  db.delete(uploads)
    .where(and(eq(uploads.threadId, threadId), eq(uploads.name, safe))).run();
}

/**
 * Give a run its own copy. Returns how many files it took.
 *
 * Driven by the ROWS, not by `readdir`: a run must take what was attached, not
 * whatever happens to be sitting in the folder.
 */
export function copyUploadsInto(
  db: Db, root: string, threadId: string, fixtureDir: string,
): number {
  let copied = 0;
  for (const up of uploadsFor(db, threadId)) {
    const from = pathOf(root, threadId, up.name);
    if (from === undefined || !existsSync(from)) continue;
    const to = join(fixtureDir, KINDS[up.kind].dir);
    mkdirSync(to, { recursive: true });
    copyFileSync(from, join(to, up.name));
    copied += 1;
  }
  return copied;
}
