import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { kindOf, safeName } from "@api/upload-kinds.ts";
import {
  copyUploadsInto, removeUpload, saveUpload, uploadsFor,
} from "@api/upload-store.ts";

/**
 * Files a person attaches in the chat.
 *
 * The filename is NOT cosmetic here: the image stage matches a beat to a photograph
 * by the words in its filename (`src/shared/image-match.ts`), so `peter-parker.jpg`
 * is what makes a beat about Peter use that face. Anything that renames an upload to
 * a hash or an id silently destroys the feature.
 *
 * Uploads belong to a CONVERSATION, not to a run: you attach a face once and every
 * render in that thread uses it.
 *
 * An attachment is an ENTITY, not a file that happens to be in a folder. The bytes
 * live on disk and the `uploads` table is the record of them, so a run can say
 * afterwards where its images came from — ADR 0010's rule, applied to the inputs a
 * person supplied rather than only to what the machine produced.
 */
const root = (): string => mkdtempSync(join(tmpdir(), "avs-up-"));
const freshDb = (): Db => createDb(join(mkdtempSync(join(tmpdir(), "avs-updb-")), "m.db"));
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("kindOf", () => {
  test("knows the image formats the image stage can actually read", () => {
    for (const n of ["a.png", "a.jpg", "a.jpeg", "a.webp", "a.avif", "A.PNG"]) {
      expect(kindOf(n)).toBe("image");
    }
  });

  test("knows the audio formats ffmpeg will take", () => {
    for (const n of ["a.wav", "a.mp3", "a.m4a", "a.aac", "a.flac", "a.ogg"]) {
      expect(kindOf(n)).toBe("audio");
    }
  });

  test("refuses anything else rather than storing a file nothing can use", () => {
    expect(kindOf("notes.pdf")).toBeUndefined();
    expect(kindOf("script.exe")).toBeUndefined();
    expect(kindOf("noextension")).toBeUndefined();
  });
});

describe("safeName", () => {
  test("keeps the stem, because the stem is what matches a beat to a face", () => {
    expect(safeName("peter-parker.jpg")).toBe("peter-parker.jpg");
  });

  test("drops any directory a browser or an attacker put in the name", () => {
    expect(safeName("../../etc/passwd.png")).toBe("etc-passwd.png");
    expect(safeName("/abs/path/mj.jpg")).toBe("abs-path-mj.jpg");
  });

  test("keeps spaces out of the way without losing the words in them", () => {
    expect(safeName("Peter Parker.JPG")).toBe("peter-parker.jpg");
  });
});

describe("saveUpload", () => {
  test("writes the file under its conversation, keeping its name", async () => {
    const dir = root();
    const db = freshDb();
    const up = await saveUpload(db, dir, "thr_1", "peter-parker.jpg", bytes("x"));
    expect(up.name).toBe("peter-parker.jpg");
    expect(up.kind).toBe("image");
    expect(readFileSync(join(dir, "thr_1", "images", "peter-parker.jpg"), "utf8")).toBe("x");
  });

  test("audio lands beside the images, not among them", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "theme.mp3", bytes("y"));
    expect(existsSync(join(dir, "thr_1", "audio", "theme.mp3"))).toBe(true);
  });

  test("refuses a kind nothing downstream can use", async () => {
    await expect(saveUpload(freshDb(), root(), "thr_1", "notes.pdf", bytes("z"))).rejects.toThrow("pdf");
  });

  test("refuses an empty file, which is always a failed upload", async () => {
    await expect(saveUpload(freshDb(), root(), "thr_1", "a.png", new Uint8Array())).rejects.toThrow("empty");
  });

  test("the same name twice replaces, because that is what re-attaching means", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("first"));
    await saveUpload(db, dir, "thr_1", "face.png", bytes("second"));
    expect(uploadsFor(db, "thr_1")).toHaveLength(1);
    expect(readFileSync(join(dir, "thr_1", "images", "face.png"), "utf8")).toBe("second");
  });
});

describe("uploadsFor", () => {
  test("lists both kinds, with the size, so the UI can show what is attached", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("abcd"));
    await saveUpload(db, dir, "thr_1", "bed.wav", bytes("ab"));
    const all = uploadsFor(db, "thr_1").sort((a, b) => a.name.localeCompare(b.name));
    expect(all.map((u) => [u.name, u.kind, u.bytes]))
      .toEqual([["bed.wav", "audio", 2], ["face.png", "image", 4]]);
  });

  test("a conversation with no uploads is empty, not an error", () => {
    expect(uploadsFor(freshDb(), "thr_nothing")).toEqual([]);
  });

  test("one conversation's uploads are not another's", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("a"));
    expect(uploadsFor(db, "thr_2")).toEqual([]);
  });
});

describe("removeUpload", () => {
  test("takes one file away and leaves the rest", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("a"));
    await saveUpload(db, dir, "thr_1", "other.png", bytes("b"));
    removeUpload(db, dir, "thr_1", "face.png");
    expect(uploadsFor(db, "thr_1").map((u) => u.name)).toEqual(["other.png"]);
  });

  test("cannot be talked into deleting outside its own conversation", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "face.png", bytes("a"));
    removeUpload(db, dir, "thr_2", "../thr_1/images/face.png");
    expect(uploadsFor(db, "thr_1")).toHaveLength(1);
  });
});

describe("video", () => {
  /**
   * Accepted and stored; nothing consumes it yet. Supplied clips are a stage that
   * does not exist, and ADR 0014 rules out GENERATING video on this machine, not
   * using a clip someone already has. Taking the file now is what makes building
   * that stage possible to test later.
   */
  test("mp4 and its neighbours are a kind of their own", () => {
    for (const n of ["clip.mp4", "clip.mov", "clip.m4v", "clip.webm"]) {
      expect(kindOf(n)).toBe("video");
    }
  });

  test("a clip is stored under its own directory, away from the stills", async () => {
    const dir = root();
    const db = freshDb();
    await saveUpload(db, dir, "thr_1", "rooftop.mp4", bytes("a"));
    expect(existsSync(join(dir, "thr_1", "video", "rooftop.mp4"))).toBe(true);
    expect(existsSync(join(dir, "thr_1", "images", "rooftop.mp4"))).toBe(false);
  });

  test("and it reaches the run with everything else", async () => {
    const dir = root();
    const db = freshDb();
    const fixture = join(root(), "fixture");
    await saveUpload(db, dir, "thr_1", "rooftop.mp4", bytes("a"));
    await saveUpload(db, dir, "thr_1", "face.png", bytes("b"));
    expect(copyUploadsInto(db, dir, "thr_1", fixture)).toBe(2);
    expect(existsSync(join(fixture, "video", "rooftop.mp4"))).toBe(true);
  });
});
