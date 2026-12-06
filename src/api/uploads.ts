import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { safeName } from "@api/upload-kinds.ts";
import {
  pathOf, pendingUploads, removeUpload, saveUpload, type Upload,
} from "@api/upload-store.ts";

/**
 * Attaching files to a conversation.
 *
 * Thin: `upload-store.ts` owns the rules about which kinds exist and what a name
 * may be, so this file is only the HTTP shape. The root is a parameter rather than
 * a constant because a test must not write into the real `uploads/`.
 *
 * Attachments hang off the THREAD, not a run: you attach a face once and every
 * render in that conversation uses it (`copyUploadsInto`, called by `spawnRun`).
 */
const CONTENT_TYPE: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".avif": "image/avif",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
  ".aac": "audio/aac", ".flac": "audio/flac", ".ogg": "audio/ogg",
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/x-m4v",
  ".webm": "video/webm",
};

/**
 * Per file. A phone video is tens of megabytes and a reference still is under
 * one; this is big enough for a real clip and small enough that a mistaken drag
 * of a finished export does not fill the disk.
 */
const MAX_BYTES = 200 * 1024 * 1024;

export function uploads(root = "uploads", dbPath = join("artifacts", "manifest.db")): Hono {
  const app = new Hono();
  // Opened per request, like the chat routes: a long-lived handle in a server that
  // also spawns writers is how SQLITE_BUSY was found the first time.
  const db = (): ReturnType<typeof createDb> => createDb(dbPath);
  // PENDING, not everything: the composer shows what has not been sent yet. A
  // consumed file lives on in its message and in the run it made.
  app.get("/threads/:id/uploads", (c) =>
    c.json({ uploads: pendingUploads(db(), c.req.param("id")) }));

  app.post("/threads/:id/uploads", async (c) => {
    const threadId = c.req.param("id");
    const body = await c.req.parseBody({ all: true });
    const sent = body["file"];
    const files = (Array.isArray(sent) ? sent : [sent]).filter((f) => f instanceof File);
    if (files.length === 0) return c.json({ error: "no file was sent" }, 400);

    const saved: Upload[] = [];
    const refused: string[] = [];
    for (const file of files) {
      if (file.size > MAX_BYTES) {
        refused.push(`${file.name} is larger than ${MAX_BYTES / 1024 / 1024} MB`);
        continue;
      }
      try {
        saved.push(await saveUpload(
          db(), root, threadId, file.name, new Uint8Array(await file.arrayBuffer()),
        ));
      } catch (err) {
        refused.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // One bad file in a drag of five must not throw away the other four — the
    // person would have to do it all again and would not know which one was wrong.
    if (saved.length === 0) return c.json({ error: refused[0] ?? "nothing was saved", refused }, 415);
    return c.json({ uploads: saved, refused }, refused.length === 0 ? 201 : 207);
  });

  app.get("/threads/:id/uploads/:name/raw", async (c) => {
    const name = safeName(c.req.param("name"));
    // The store owns where a file lives; duplicating that here is how the two
    // quietly stop agreeing.
    const full = pathOf(root, c.req.param("id"), name);
    if (full === undefined || !existsSync(full)) return c.json({ error: "no such upload" }, 404);
    return new Response(Bun.file(full), {
      headers: { "content-type": CONTENT_TYPE[extname(name).toLowerCase()] ?? "application/octet-stream" },
    });
  });

  app.delete("/threads/:id/uploads/:name", (c) => {
    const d = db();
    removeUpload(d, root, c.req.param("id"), c.req.param("name"));
    return c.json({ uploads: pendingUploads(d, c.req.param("id")) });
  });

  return app;
}
