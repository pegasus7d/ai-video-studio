import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { removeUpload, saveUpload, uploadsFor } from "@api/upload-store.ts";

/**
 * An attachment is an ENTITY, not a file that happens to be in a folder.
 *
 * Split from upload-store.test.ts at the 200-line cap: that file is about where
 * bytes go and what a name may be; this one is about the record of them. The bytes
 * live on disk and the `uploads` table says they were attached — the same split the
 * manifest already makes for artifacts, and for the same reason. A run that used
 * someone's photograph must be able to account for it afterwards (ADR 0010).
 */
const root = (): string => mkdtempSync(join(tmpdir(), "avs-up-"));
const freshDb = (): Db => createDb(join(mkdtempSync(join(tmpdir(), "avs-updb-")), "m.db"));
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("the record, not just the file", () => {
  /**
   * The table is what makes an attachment a thing the system knows about. A folder
   * can be written to by anything; a row says "this was attached, in this
   * conversation, at this moment, and it is this many bytes" — which is what lets a
   * finished run account for where its images came from.
   */
  test("attaching writes a row, and the row is what is listed", () => {
    const db = freshDb();
    const dir = root();
    return saveUpload(db, dir, "thr_1", "peter-parker.jpg", bytes("xx")).then(() => {
      expect(uploadsFor(db, "thr_1")).toEqual([
        { name: "peter-parker.jpg", kind: "image", bytes: 2 },
      ]);
    });
  });

  test("a file dropped into the folder by hand is not an attachment", async () => {
    // Two different databases over one directory: the second has no row, and must
    // not pick up the first's file. Otherwise the record means nothing.
    const dir = root();
    await saveUpload(freshDb(), dir, "thr_1", "stray.png", bytes("x"));
    expect(uploadsFor(freshDb(), "thr_1")).toEqual([]);
  });

  test("detaching removes the row and the file together", async () => {
    const db = freshDb();
    const dir = root();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("x"));
    removeUpload(db, dir, "thr_1", "face.png");
    expect(uploadsFor(db, "thr_1")).toEqual([]);
    expect(existsSync(join(dir, "thr_1", "images", "face.png"))).toBe(false);
  });

  test("re-attaching the same name replaces the row rather than duplicating it", async () => {
    const db = freshDb();
    const dir = root();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("x"));
    await saveUpload(db, dir, "thr_1", "face.png", bytes("xxxx"));
    expect(uploadsFor(db, "thr_1")).toEqual([{ name: "face.png", kind: "image", bytes: 4 }]);
  });
});
