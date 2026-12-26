import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { KINDS, kindOf, safeId, safeName, type UploadKind } from "@api/upload-kinds.ts";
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
export interface Upload {
  readonly name: string;
  readonly kind: UploadKind;
  readonly bytes: number;
}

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
    // Picking the same photograph again means you want it again, so the mark goes.
    consumedAt: null,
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

/**
 * The ones no message has taken yet — what the composer shows.
 *
 * Everything attached was the wrong list: after sending, a reload put the spent
 * chips straight back, so they read as still waiting to go.
 */
export function pendingUploads(db: Db, threadId: string): Upload[] {
  return db.select().from(uploads)
    .where(and(eq(uploads.threadId, threadId), isNull(uploads.consumedAt)))
    .orderBy(asc(uploads.createdAt), asc(uploads.name)).all()
    .map((r) => ({ name: r.name, kind: r.kind as UploadKind, bytes: r.bytes }));
}

/** A message took these. Marks, never deletes. */
export function consumeUploads(
  db: Db, threadId: string, names: ReadonlyArray<string>, at: Date = new Date(),
): void {
  if (names.length === 0) return;
  db.update(uploads).set({ consumedAt: at })
    .where(and(eq(uploads.threadId, threadId), inArray(uploads.name, names.map(safeName))))
    .run();
}

/** The message that took these was refused after all: they wait in the composer again. */
export function releaseUploads(db: Db, threadId: string, names: ReadonlyArray<string>): void {
  if (names.length === 0) return;
  db.update(uploads).set({ consumedAt: null })
    .where(and(eq(uploads.threadId, threadId), inArray(uploads.name, names.map(safeName)))).run();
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
 *
 * `only` names the files THIS message carried. Attachments are consumed by the
 * message that sends them, so a run takes those and not everything ever attached
 * to the conversation — otherwise a face attached for the first video turns up in
 * the fourth with nothing on screen to explain it. Omitting `only` means all of
 * them, for callers that have no message.
 */
export function copyUploadsInto(
  db: Db, root: string, threadId: string, fixtureDir: string,
  only?: ReadonlyArray<string>,
): number {
  const wanted = only === undefined ? undefined : new Set(only.map(safeName));
  let copied = 0;
  for (const up of uploadsFor(db, threadId)) {
    if (wanted !== undefined && !wanted.has(up.name)) continue;
    const from = pathOf(root, threadId, up.name);
    if (from === undefined || !existsSync(from)) continue;
    const to = join(fixtureDir, KINDS[up.kind].dir);
    mkdirSync(to, { recursive: true });
    copyFileSync(from, join(to, up.name));
    copied += 1;
  }
  return copied;
}
