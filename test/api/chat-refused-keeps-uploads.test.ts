import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { createThread } from "@core/thread-store.ts";
import { pendingUploads, saveUpload } from "@api/upload-store.ts";
import * as live from "@api/live.ts";
import { chat } from "@api/chat.ts";

/**
 * A send the studio refused ("a render is already going") must not spend the
 * files it carried. It did: the owner retried and the run had no images, so it
 * generated ten (run_mxkg02s4).
 */
const home = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "avs-refused-"));
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

test("a refused send keeps its attachments pending", async () => {
  process.chdir(dir);
  mkdirSync("artifacts", { recursive: true });
  const db = createDb(join("artifacts", "manifest.db"));
  const threadId = createThread(db, "");
  await saveUpload(db, "uploads", threadId, "a.png", new Uint8Array([137, 80, 78, 71]));
  live.begin("run_busy", ["image"]);
  const res = await chat().request("/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadId, text: "make a video about rockets", attachments: [{ name: "a.png" }] }),
  });
  expect(((await res.json()) as { kind: string }).kind).toBe("refused");
  expect(pendingUploads(db, threadId).map((u) => u.name)).toEqual(["a.png"]);
});
