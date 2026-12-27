import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cast } from "@api/cast.ts";
import { castReply } from "@api/chat-cast.ts";
import { castCommand } from "@cli/cast-command.ts";
import { createDb } from "@core/db/client.ts";
import { createThread, messagesFor } from "@core/thread-store.ts";
import { loadSeries } from "@shared/series.ts";

/** The panel, the chat and the command line change the cast through one function, and play one sample. */
const dir = mkdtempSync(join(tmpdir(), "cast-route-"));
const fake = join(dir, "python");
writeFileSync(join(dir, "fake.py"), `
import json, sys, wave
print(json.dumps({"type": "ready", "loadMs": 0}), flush=True)
for raw in sys.stdin:
    job = json.loads(raw); open(${JSON.stringify(join(dir, "jobs"))}, "a").write(raw)
    words = [{"word": w, "startMs": i * 200, "endMs": i * 200 + 200} for i, w in enumerate(job["text"].split())]
    ms = 200 * len(words)
    with wave.open(job["outPath"], "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(24000); f.writeframes(b"\\x00\\x00" * 24 * ms)
    print(json.dumps({"type": "result", "unitId": job["unitId"], "ok": True, "audioPath": job["outPath"], "sampleRate": 24000, "audioDurationMs": ms, "words": words}), flush=True)
`);
writeFileSync(fake, `#!/bin/sh\nexec python3 ${join(dir, "fake.py")}\n`);
chmodSync(fake, 0o755);
const was = process.env["AVS_PYTHON"];
afterAll(() => { rmSync(dir, { recursive: true, force: true }); if (was === undefined) delete process.env["AVS_PYTHON"]; else process.env["AVS_PYTHON"] = was; });
const root = join(dir, "series"), samples = join(dir, "samples");
beforeEach(() => { process.env["AVS_PYTHON"] = fake; cpSync("series", root, { recursive: true }); });
let busy = false;
const app = cast({ root, samples, busy: () => busy });
const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const pim = () => loadSeries("juno-and-pim", root).characters["Pim"]!;
const jobs = () => (existsSync(join(dir, "jobs")) ? readFileSync(join(dir, "jobs"), "utf8").trim().split("\n").length : 0);

describe("the panel's routes", () => {
  test("GET: each character and the narrator, and the voices on offer in plain words", async () => {
    const v = await (await app.request("/cast")).json() as { series: Array<{ id: string; rows: Array<{ who: string }>; problems: object }>; voices: Array<{ id: string; name: string; says: string; language: string }> };
    expect(v.series.find((s) => s.id === "juno-and-pim")?.rows.map((r) => r.who)).toEqual(["Juno", "Pim", "Narrator"]);
    expect(v.voices.find((x) => x.id === "Vasant")).toMatchObject({ language: "hi", says: "mature man, steady" });
  });
  test("POST saves the bible and answers the new cast; a voice that is not there is refused", async () => {
    expect((await post("/cast/juno-and-pim", { who: "Pim", voice: "Vasant", style: "deep" })).status).toBe(200);
    expect(pim()).toMatchObject({ voice: { hi: "Vasant" }, voiceStyle: "deep" });
    const no = await post("/cast/juno-and-pim", { who: "Pim", voice: "Nobody" });
    expect([no.status, await no.json()]).toEqual([400, { error: "There is no voice called Nobody." }]);
  });
  test("two characters given one voice: saved, and the panel is told before a film is", async () => {
    await post("/cast/juno-and-pim", { who: "Pim", voice: "Ishwari" });
    const v = await (await app.request("/cast")).json() as { series: Array<{ problems: { hi?: string } }> };
    expect(v.series[0]!.problems.hi).toContain("Juno and Pim have the same voice");
  });
  test("a sample is made once, then kept; none is made while a film is", async () => {
    const before = jobs();
    const get = () => app.request("/cast/sample?voice=Vasant&style=deep");
    const r = await get();
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "audio/wav"]);
    await get();
    expect(jobs() - before).toBe(1);
    busy = true;
    expect((await get()).status).toBe(200);
    const wait = await app.request("/cast/sample?voice=Anirban");
    expect([wait.status, await wait.json()]).toEqual([409, { error: "A film is being made. Play this once it is done." }]);
    busy = false;
    expect((await app.request("/cast/sample?voice=../../etc")).status).toBe(400);
  });
});

describe("the chat", () => {
  const db = createDb(join(dir, "m.db"));
  test("a voice, then a mood: kept in the thread, with a sample to play", () => {
    const id = createThread(db, "t");
    expect(castReply(db, id, "Pim uses Vasant", root)?.body).toEqual({ kind: "cast", says: "Pim now speaks as Vasant.", voice: "Vasant", style: "" });
    expect(castReply(db, id, "make Pim's voice more eerie", root)?.body).toEqual({ kind: "cast", says: "Pim's voice is now eerie.", voice: "Vasant", style: "eerie" });
    expect(pim()).toMatchObject({ voice: { en: "af_sky", hi: "Vasant" }, voiceStyle: "eerie" });
    expect(JSON.parse(messagesFor(db, id).at(-1)!.payload)).toMatchObject({ kind: "cast" });
  });
  test("a voice somebody else has is saved, and said", () => {
    expect(castReply(db, createThread(db, "t"), "Pim uses Ishwari", root)?.body["says"]).toBe("Pim now speaks as Ishwari. Juno and Pim have the same voice (Ishwari). Give one of them another in Cast.");
  });
  test("somebody who is not in any series is refused; other words are not answered here", () => {
    expect(castReply(db, createThread(db, "t"), "Zorawar uses Vasant", root)?.body).toMatchObject({ kind: "refused", reason: expect.stringContaining("nobody called Zorawar") });
    expect(castReply(db, createThread(db, "t"), "make a film about Pim", root)).toBeUndefined();
  });
});

describe("avs cast", () => {
  const run = (...args: string[]) => castCommand(args, { root, samples });
  test("set, list, sample", async () => {
    expect(await run("set", "Pim", "Vasant", "--style", "deep")).toEqual({ code: 0, out: "Pim now speaks as Vasant. Pim's voice is now deep.\n" });
    expect((await run("list")).out).toMatch(/Pim\s+en af_sky \(kokoro\)\s+hi Vasant \(maya2\)\s+deep/u);
    const wav = (await run("sample", "Pim")).out.trim();
    expect(existsSync(wav)).toBe(true);
  });
  test("a mistake is a line and a code", async () => {
    expect(await run("set", "Pim", "Nobody")).toEqual({ code: 2, out: "There is no voice called Nobody.\n" });
    expect((await run("what")).code).toBe(2);
  });
});
