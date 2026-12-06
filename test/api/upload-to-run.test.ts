import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { copyUploadsInto, saveUpload } from "@api/upload-store.ts";

/**
 * What a run takes with it.
 *
 * Split from upload-store.test.ts at the 200-line cap: storing a file and handing
 * it to a render are different subjects. The run gets its OWN copy, the rule
 * `local/folder` already follows when it copies images into the artifact store — a
 * finished run must not change meaning because someone detached a photograph.
 */
const root = (): string => mkdtempSync(join(tmpdir(), "avs-up2run-"));
const freshDb = (): Db => createDb(join(mkdtempSync(join(tmpdir(), "avs-up2db-")), "m.db"));
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("copyUploadsInto", () => {
  /**
   * The run gets its OWN copy, the same rule local/folder already follows when it
   * copies images into the artifact store: a run stays reproducible even if the
   * person deletes the attachment afterwards.
   */
  test("images land where the image stage looks for them", async () => {
    const dir = root();
    const db = freshDb();
    const fixture = join(root(), "fixture");
    await saveUpload(db, dir, "thr_1", "peter-parker.jpg", bytes("a"));
    expect(copyUploadsInto(db, dir, "thr_1", fixture)).toBe(1);
    expect(existsSync(join(fixture, "images", "peter-parker.jpg"))).toBe(true);
  });

  test("audio comes along too, under its own directory", async () => {
    const dir = root();
    const db = freshDb();
    const fixture = join(root(), "fixture");
    await saveUpload(db, dir, "thr_1", "bed.wav", bytes("a"));
    copyUploadsInto(db, dir, "thr_1", fixture);
    expect(existsSync(join(fixture, "audio", "bed.wav"))).toBe(true);
  });

  test("nothing attached copies nothing and makes no empty directories", () => {
    const dir = root();
    const db = freshDb();
    const fixture = join(root(), "fixture");
    expect(copyUploadsInto(db, dir, "thr_1", fixture)).toBe(0);
    expect(existsSync(join(fixture, "images"))).toBe(false);
  });
});

describe("only what this message carried", () => {
  /**
   * Attachments are consumed by the message that sends them, so a run takes the
   * files that went with ITS request — not everything ever attached to the
   * conversation. Otherwise a face attached for video one silently appears in
   * video four, and nothing on screen would explain why.
   */
  test("copies only the named files", async () => {
    const db = freshDb();
    const dir = root();
    const fixture = join(root(), "fixture");
    await saveUpload(db, dir, "thr_1", "wanted.png", bytes("a"));
    await saveUpload(db, dir, "thr_1", "older.png", bytes("b"));
    expect(copyUploadsInto(db, dir, "thr_1", fixture, ["wanted.png"])).toBe(1);
    expect(existsSync(join(fixture, "images", "wanted.png"))).toBe(true);
    expect(existsSync(join(fixture, "images", "older.png"))).toBe(false);
  });

  test("an empty list copies nothing — it means this message carried none", () => {
    const db = freshDb();
    const fixture = join(root(), "fixture");
    expect(copyUploadsInto(db, root(), "thr_1", fixture, [])).toBe(0);
  });

  test("no list at all still means everything, for callers that do not care", async () => {
    const db = freshDb();
    const dir = root();
    const fixture = join(root(), "fixture");
    await saveUpload(db, dir, "thr_1", "a.png", bytes("a"));
    await saveUpload(db, dir, "thr_1", "b.png", bytes("b"));
    expect(copyUploadsInto(db, dir, "thr_1", fixture)).toBe(2);
  });

  test("a name that was never attached is ignored, not an error", async () => {
    const db = freshDb();
    const dir = root();
    const fixture = join(root(), "fixture");
    await saveUpload(db, dir, "thr_1", "a.png", bytes("a"));
    expect(copyUploadsInto(db, dir, "thr_1", fixture, ["a.png", "ghost.png"])).toBe(1);
  });
});
