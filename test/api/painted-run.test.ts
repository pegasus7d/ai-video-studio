import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chat } from "@api/chat.ts";
import * as live from "@api/live.ts";
import { paintedRun } from "@api/painted-run.ts";
import { contextFor } from "@api/tool-context.ts";
import { pendingUploads, saveUpload } from "@api/upload-store.ts";
import { createDb } from "@core/db/client.ts";
import { createThread } from "@core/thread-store.ts";

/** A chat turn that asks for a painted film (ADR 0043), up to the moment a run would start. */
const home = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "painted-run-"));
const saw = { "juno.jpg": { what: "character", kind: "girl", look: "one girl with orange buns", layout: "" }, "play-park.jpg": { what: "place", kind: "a soft-play hall", look: "a hall with a foam pit", layout: "the pit is on the right" } };
const fake = Bun.serve({ port: 0, fetch: async (req) => {
  if (new URL(req.url).pathname === "/api/tags") return Response.json({ models: [{ name: "qwen3-vl:8b" }] });
  if (req.method !== "POST") return Response.json({ version: "fake" });
  const { images, prompt } = await req.json() as { images?: string[]; prompt?: string };
  if (images?.length === 0) return Response.json({ response: JSON.stringify({ named: prompt!.includes("called: play park") ? "somewhere" : "someone" }) });
  return Response.json(images === undefined ? {} : { response: JSON.stringify(prompt!.includes("Leave out every person") ? saw["play-park.jpg"] : saw["juno.jpg"]) });
} });
const was = process.env["OLLAMA_HOST"];
beforeEach(() => { process.env["OLLAMA_HOST"] = `http://127.0.0.1:${fake.port}`; });
afterAll(() => { process.chdir(home); fake.stop(true); rmSync(dir, { recursive: true, force: true }); if (was === undefined) delete process.env["OLLAMA_HOST"]; else process.env["OLLAMA_HOST"] = was; });
const db = createDb(join(dir, "m.db"));
const send = async (names: string[]) => {
  const threadId = createThread(db, "");
  for (const n of names) await saveUpload(db, join(dir, "uploads"), threadId, n, readFileSync(join(home, "series/juno-and-pim", n)));
  return { threadId, attachments: names, root: join(dir, "uploads"), minutes: 0.5 };
};

describe("paintedRun", () => {
  test("the attached pictures are who and where, in small previews, and the reply says so with the time", async () => {
    const r = await paintedRun({ ...await send(["juno.jpg", "play-park.jpg"]), said: "make an animated reel about Juno and the pit", topic: "Juno and the pit" });
    if (r?.ok !== true) throw new Error(JSON.stringify(r));
    expect(r).toMatchObject({ topic: "Juno and the pit", quality: "preview" });
    expect(r.series).toContain("images/juno.jpg");
    expect(r.says).toBe("9:16, Juno in play park, from your pictures — small previews, about 1 h 46 min on a Colab T4 (estimate) — ask for “full quality” when you like it");
  });
  test("no pictures: the profile's own series, and it says whose", async () => {
    const r = await paintedRun({ said: "make a 3D reel about a jump in full quality", topic: "a jump in full quality", minutes: 0.5, attachments: [] });
    expect(r).toMatchObject({ ok: true, topic: "a jump", quality: "final", says: expect.stringContaining("with Juno and Pim, as no pictures came with it") });
    expect(r).not.toHaveProperty("series");
  });
  test("any other film is left alone", async () => {
    expect(await paintedRun({ said: "make a video about jazz", topic: "jazz", minutes: 0.5, attachments: ["a.png"] })).toBeUndefined();
  });
});

test("the bible and the quality travel to the run", async () => {
  const started: object[] = [];
  const ctx = contextFor({ caller: "chat", spawnWith: (o) => { started.push(o); }, profileId: "animated-3d", formatId: "animated", series: "id: x", quality: "preview" });
  await ctx.spawn!({ kind: "generate", topic: "t" });
  expect(started[0]).toMatchObject({ profileId: "animated-3d", formatId: "animated", series: "id: x", quality: "preview" });
});

test("a turn with no picture of the place starts nothing, says why, and gives the picture back", async () => {
  const work = join(dir, "work");
  mkdirSync(join(work, "artifacts"), { recursive: true });
  for (const d of ["profiles", "series"]) cpSync(join(home, d), join(work, d), { recursive: true });
  process.chdir(work);
  const store = createDb(join("artifacts", "manifest.db"));
  const threadId = createThread(store, "");
  await saveUpload(store, "uploads", threadId, "juno.jpg", readFileSync(join(home, "series/juno-and-pim/juno.jpg")));
  // Other test files leave runs going in this process, and a busy studio refuses for another reason.
  for (const r of live.list()) if (r.status === "running") live.finish(r.runId, "done", []);
  const res = await chat().request("/chat", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadId, text: "make a 3D reel about Juno", attachments: [{ name: "juno.jpg" }] }) });
  process.chdir(home);
  expect(await res.json()).toEqual({ kind: "refused", reason: expect.stringContaining("no picture of the place") });
  expect(pendingUploads(store, threadId).map((u) => u.name)).toEqual(["juno.jpg"]);
});

describe("a talking scene (ADR 0044)", () => {
  const said = "make a talking scene about Juno wanting to jump, and Pim being worried in full quality";
  const topic = "Juno wanting to jump, and Pim being worried in full quality";

  test("goes to the profile where characters speak, small unless asked, and says who and how long", async () => {
    const r = await paintedRun({ said: said.replace(" in full quality", ""), topic: topic.replace(" in full quality", ""), minutes: 0.5, attachments: [] });
    expect(r).toMatchObject({ ok: true, profileId: "dialogue-3d", quality: "preview", topic: "Juno wanting to jump, and Pim being worried" });
    expect(r?.ok === true && r.says).toContain("Juno and Pim talking, one shot a line, about 9 min a shot on a Colab T4 (estimate)");
    expect(await paintedRun({ said, topic, minutes: 0.5, attachments: [] })).toMatchObject({ quality: "final" });
    expect(await paintedRun({ said: "make a 3D reel about a kite", topic: "a kite", minutes: 0.5, attachments: [] })).toMatchObject({ profileId: "animated-3d" });
  });

  test("with your own pictures it is refused: they have no voices yet", async () => {
    const r = await paintedRun({ said, topic, minutes: 0.5, attachments: ["mum.jpg"] });
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("voice") });
  });

  test("a film about talking is not one", async () => {
    expect(await paintedRun({ said: "make a video about talking parrots", topic: "talking parrots", minutes: 0.5, attachments: [] })).toBeUndefined();
  });

  test("two characters with one voice stop it before anything is started, in one line", async () => {
    const work = join(dir, "same-voice");
    for (const d of ["profiles", "series"]) cpSync(join(home, d), join(work, d), { recursive: true });
    const yaml = join(work, "series/juno-and-pim/series.yaml");
    writeFileSync(yaml, readFileSync(yaml, "utf8").replace("hi: Nakul", "hi: Ishwari"));
    process.chdir(work);
    try {
      const o = { said, topic, minutes: 0.5, attachments: [] };
      expect(await paintedRun({ ...o, language: "hi" })).toEqual({ ok: false, reason: "Juno and Pim have the same voice (Ishwari). Give one of them another in Cast." });
      expect(await paintedRun({ ...o, language: "en" })).toMatchObject({ ok: true });
    } finally { process.chdir(home); }
  });
});
