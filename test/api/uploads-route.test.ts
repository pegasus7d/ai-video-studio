import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { uploads } from "@api/uploads.ts";

/**
 * Attaching files from the chat.
 *
 * The route is thin on purpose — `upload-store.ts` owns the rules about kinds and
 * names — so what is tested here is the HTTP shape: what a browser sends, what it
 * gets back, and what happens when it sends something the pipeline cannot use.
 */
const app = (): { app: ReturnType<typeof uploads>; root: string } => {
  const root = mkdtempSync(join(tmpdir(), "avs-upr-"));
  // Its own manifest as well as its own tree: the record is half of an upload.
  return { app: uploads(root, join(root, "m.db")), root };
};

const form = (files: Array<[string, string]>): FormData => {
  const body = new FormData();
  for (const [name, text] of files) body.append("file", new File([text], name));
  return body;
};

describe("POST /threads/:id/uploads", () => {
  test("stores what was sent and answers with everything now attached", async () => {
    const { app: a } = app();
    const res = await a.request("/threads/thr_1/uploads", {
      method: "POST", body: form([["peter-parker.jpg", "x"]]),
    });
    expect(res.status).toBe(201);
    const body = await res.json() as { uploads: Array<{ name: string; kind: string; bytes: number }> };
    expect(body.uploads).toEqual([{ name: "peter-parker.jpg", kind: "image", bytes: 1 }]);
  });

  test("takes several files in one request, because people drag several at once", async () => {
    const { app: a } = app();
    const res = await a.request("/threads/thr_1/uploads", {
      method: "POST", body: form([["face.png", "x"], ["bed.wav", "yy"], ["clip.mp4", "zzz"]]),
    });
    const body = await res.json() as { uploads: Array<{ kind: string }> };
    expect(body.uploads.map((u) => u.kind).sort()).toEqual(["audio", "image", "video"]);
  });

  test("a file the pipeline cannot use is refused, and says what it would take", async () => {
    const { app: a } = app();
    const res = await a.request("/threads/thr_1/uploads", {
      method: "POST", body: form([["notes.pdf", "x"]]),
    });
    expect(res.status).toBe(415);
    expect((await res.json() as { error: string }).error).toContain("png");
  });

  test("one bad file does not throw away the good ones sent with it", async () => {
    // Dropping a whole drag because one item was a PDF would make the person do it
    // all again, and they would not know which one was wrong.
    const { app: a } = app();
    const res = await a.request("/threads/thr_1/uploads", {
      method: "POST", body: form([["face.png", "x"], ["notes.pdf", "y"]]),
    });
    expect(res.status).toBe(207);
    const body = await res.json() as { uploads: Array<{ name: string }>; refused: string[] };
    expect(body.uploads.map((u) => u.name)).toEqual(["face.png"]);
    expect(body.refused[0]).toContain("notes.pdf");
  });

  test("a request with no file at all is a bad request, not an empty success", async () => {
    const { app: a } = app();
    const res = await a.request("/threads/thr_1/uploads", { method: "POST", body: new FormData() });
    expect(res.status).toBe(400);
  });
});

describe("GET /threads/:id/uploads", () => {
  test("lists what is attached to that conversation", async () => {
    const { app: a } = app();
    await a.request("/threads/thr_1/uploads", { method: "POST", body: form([["face.png", "x"]]) });
    const res = await a.request("/threads/thr_1/uploads");
    expect((await res.json() as { uploads: unknown[] }).uploads).toHaveLength(1);
  });

  test("a conversation with nothing attached answers with nothing, not 404", async () => {
    const { app: a } = app();
    const res = await a.request("/threads/thr_empty/uploads");
    expect(res.status).toBe(200);
    expect((await res.json() as { uploads: unknown[] }).uploads).toEqual([]);
  });
});

describe("the file itself", () => {
  test("comes back with a content type a browser can show", async () => {
    const { app: a } = app();
    await a.request("/threads/thr_1/uploads", { method: "POST", body: form([["face.png", "x"]]) });
    const res = await a.request("/threads/thr_1/uploads/face.png/raw");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
  });

  test("a file that is not there is 404, not an empty 200", async () => {
    const { app: a } = app();
    expect((await a.request("/threads/thr_1/uploads/nope.png/raw")).status).toBe(404);
  });
});

describe("DELETE", () => {
  test("detaches one file", async () => {
    const { app: a } = app();
    await a.request("/threads/thr_1/uploads", {
      method: "POST", body: form([["face.png", "x"], ["other.png", "y"]]),
    });
    await a.request("/threads/thr_1/uploads/face.png", { method: "DELETE" });
    const res = await a.request("/threads/thr_1/uploads");
    const body = await res.json() as { uploads: Array<{ name: string }> };
    expect(body.uploads.map((u) => u.name)).toEqual(["other.png"]);
  });
});
