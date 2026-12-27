import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Edits } from "@core/edits.ts";
import { createDb } from "@core/db/client.ts";
import { putRun } from "@core/manifest.ts";
import { putToolCall } from "@core/tool-log.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { appendMessage, createThread } from "@core/thread-store.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { pendingUploads, saveUpload } from "@api/upload-store.ts";
import { doFootage } from "@api/footage-run.ts";
import { doReshape } from "@api/chat-actions.ts";
import { argvForRun, prepareFixture, type SpawnOptions } from "@api/spawn-run.ts";
import { editsBefore } from "@api/submit-edit.ts";
import { chat } from "@api/chat.ts";
import { readClips } from "@api/edit-turn.ts";
import { withStaged } from "@api/film-of.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import * as live from "@api/live.ts";

/** Joining clips from the chat, up to the moment the child process would start. */
const home = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "avs-join-"));
const NAMES = ["clip1-juno.mp4", "clip2-spiderman.mp4"];
let threadId = "";
const db = () => createDb(join("artifacts", "manifest.db"));
const started: SpawnOptions[] = [];
const spawnWith = (o: SpawnOptions): void => { started.push(o); };

beforeAll(async () => {
  const { path: ffmpeg } = await resolveFfmpeg();
  process.chdir(dir);
  mkdirSync("artifacts", { recursive: true });
  threadId = createThread(db(), "");
  for (const [name, size, s] of [[NAMES[0]!, "48x84", 0.4], [NAMES[1]!, "72x128", 1]] as const) {
    await runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", `color=red:s=${size}:r=24:d=${s}`, "-pix_fmt", "yuv420p", join(dir, name)]);
    await saveUpload(db(), "uploads", threadId, name, readFileSync(join(dir, name)));
  }
}, 30_000);
beforeEach(() => { started.length = 0; });
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

const film = { kind: "film" as const, clips: [NAMES[1]!, NAMES[0]!], format: "auto" as const, ops: [], rest: "", unused: [] };
const post = async (body: object) => (await chat().request("/chat", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ threadId, ...body }),
})).json() as Promise<{ kind: string; reason?: string }>;
const sent = (names: string[]) => names.map((name) => ({ name }));

describe("a message with clips", () => {
  test("starts a footage run with those clips, in that order, and says so", async () => {
    const out = await doFootage(film, { threadId, spawnWith });
    expect(out).toMatchObject({ status: 202, body: { kind: "run", shape: "9:16 vertical" } });
    expect(String(out.body["pictures"])).toContain("clip2-spiderman.mp4, then clip1-juno.mp4");
    expect(started[0]).toMatchObject({ profileId: "footage", formatId: "short", clipOrder: film.clips, attachments: film.clips });
  });

  test("the crossfade it asked for is in the first render, no longer than half the clip before it", async () => {
    const fade = { op: "transition", into: "clip-0001", kind: "crossfade", ms: 1000 } as const;
    await doFootage({ ...film, clips: NAMES, ops: [fade] }, { threadId, spawnWith });
    const [op] = started[0]?.edits?.clips ?? [];
    expect(op).toMatchObject({ op: "transition", into: "clip-0001", kind: "crossfade" });
    // The clip is 0.4 s, give or take a frame.
    expect(op?.op === "transition" ? op.ms : 0).toBeLessThan(230);
  });

  test("what the words left for the cutter is said on the card; a sound it cannot use is too", async () => {
    const { body } = await doFootage({ ...film, rest: "trim the first clip to 5 seconds", unused: ["song.mp3"] }, { threadId, spawnWith });
    expect(body["then"]).toBe("trim the first clip to 5 seconds");
    expect(String(body["pictures"])).toContain("song.mp3 is not used");
  });

  test("“with captions” starts the film with them on, clips edited or not; without the words, nothing is said", async () => {
    const { body } = await doFootage({ ...film, captions: "on" }, { threadId, spawnWith });
    expect(started[0]?.edits?.showCaptions).toBe("on");
    expect(String(body["pictures"])).toContain("captions on");
    await doFootage(film, { threadId, spawnWith });
    expect(started[1]?.edits).toBeUndefined();
  });

  test("“trim to 1 second” is measured against the clips and is in the first render too", async () => {
    const { body } = await doFootage({ ...film, clips: NAMES, rest: "trim to 1 second" }, { threadId, spawnWith });
    expect(body["then"]).toBeUndefined();
    expect(started[0]?.edits?.clips).toMatchObject([{ op: "trim", clip: "clip-0001", edge: "end" }]);
  });

  test("the run's own fixture holds the clips and their order, and the child reads the edits", () => {
    const opts: SpawnOptions = { runId: "run_x", profileId: "footage", formatId: "short", projectId: "run_x", fixtureDir: "", minutes: 1, stages: [],
      topic: "two clips", threadId, attachments: film.clips, clipOrder: film.clips, edits: Edits.parse({ clips: [{ op: "delete", clip: "clip-0001" }] }) };
    const { fixtureDir, editsPath } = prepareFixture(opts);
    expect(readFileSync(join(fixtureDir, "video", "order.txt"), "utf8")).toBe(`${film.clips.join("\n")}\n`);
    expect(JSON.parse(readFileSync(editsPath!, "utf8"))).toMatchObject({ clips: [{ op: "delete" }] });
    expect(argvForRun(opts, fixtureDir, editsPath).join(" ")).toContain(`--edits ${editsPath}`);
  });
});

describe("files wait in the composer unless a film took them", () => {
  const pending = () => pendingUploads(db(), threadId).map((u) => u.name);

  test("a question gives them back", async () => {
    expect((await post({ text: "make a video", attachments: sent([...NAMES, "a.png"]) })).kind).toBe("ask");
    expect(pending()).toEqual(NAMES);
  });

  test("so does an instruction with no film to work on", async () => {
    await saveUpload(db(), "uploads", threadId, "face.png", new Uint8Array([1]));
    const r = await post({ text: "make it punchier", attachments: sent(["face.png"]) });
    expect(r).toMatchObject({ kind: "refused" });
    expect(pending()).toContain("face.png");
  });

  test("and a render already going", async () => {
    live.begin("run_busy_join", ["ingest"]);
    try { expect((await post({ text: "join these", attachments: sent(NAMES) })).kind).toBe("refused"); }
    finally { live.finish("run_busy_join", "done", []); }
    expect(pending()).toEqual(expect.arrayContaining(NAMES));
  });
});

describe("one edit after another", () => {
  const clips = [{ op: "transition", into: "clip-0001", kind: "crossfade", ms: 300 }];
  const row = { projectId: "run_first", profileId: "footage", topic: "two clips", sources: "", targetMinutes: 1, seed: 0, startedAt: new Date() };

  test("a render starts from the edits the run before it was made with", () => {
    putRun(db(), { ...row, runId: "run_first", formatId: "short", fixtureDir: "/f", edits: JSON.stringify({ clips }) });
    expect(editsBefore(db(), "run_first", { op: "trim", clip: "clip-0000", edge: "end", toMs: 5000 }).clips)
      .toEqual([...clips, { op: "trim", clip: "clip-0000", edge: "end", toMs: 5000 }] as never);
  });

  test("the next instruction is read against the film with what is staged, not as last rendered", () => {
    const raw = buildFootage({ canvas: { width: 1080, height: 1920, fps: 24 }, assets: { "clip-0000": "a", "clip-0001": "b" },
      clips: [0, 1].map((i) => ({ assetId: `clip-000${i}`, name: NAMES[i]!, durationMs: 7000, hasAudio: true })) });
    const film = withStaged(raw, [{ op: "move", clip: "clip-0001", after: "start" }]);
    expect(film.version === 2 && film.segments[0]?.shots.map((s) => s.id)).toEqual(["clip-0001", "clip-0000"]);
    expect(withStaged(raw, [])).toBe(raw);
  });

  test("“trim the dead air” is worked out from what ingest measured, once and not twice", () => {
    const film = buildFootage({ canvas: { width: 1080, height: 1920, fps: 24 }, assets: { "clip-0000": "a", "clip-0001": "b" },
      clips: [{ assetId: "clip-0000", name: "own.mp4", durationMs: 5167, hasAudio: true, words: [{ word: "Wait!", startMs: 0, endMs: 4400 }],
        measured: { speech: { startMs: 2840, endMs: 4460 }, live: { startMs: 0, endMs: 5167 } } },
      { assetId: "clip-0001", name: "jump.mp4", durationMs: 5000, hasAudio: false, measured: { live: { startMs: 0, endMs: 5000 } } }] });
    const { ops } = readClips(film, "trim the dead air");
    expect(ops).toEqual([{ op: "trim", clip: "clip-0000", edge: "start", toMs: 2540 }, { op: "trim", clip: "clip-0000", edge: "end", toMs: 4760 }]);
    const again = readClips(withStaged(film, ops as never) as typeof film, "trim the dead air");
    expect(again.ops).toEqual([]);
    expect(again.nothing).toContain("no dead time");
  });

  test("“make it landscape” keeps a joined film's clips and edits; it made a film of the topic instead", async () => {
    await doReshape(db(), { runId: "run_first", format: "long", threadId }, spawnWith);
    expect(started[0]).toMatchObject({ profileId: "footage", formatId: "long", fixtureDir: "/f", projectId: "run_first", edits: { clips } });
    expect(started[0]?.topic).toBeUndefined();
  });

  test("an edit the cutter staged is where a reloaded chat stands", async () => {
    const t = createThread(db(), "");
    appendMessage(db(), { threadId: t, role: "studio", payload: JSON.stringify({ kind: "thinking", turnId: "turn_a" }) });
    putToolCall(db(), { turnId: "turn_a", seq: 0, tool: "reply", caller: "cutter", args: {}, ok: true, durationMs: 0, result: { kind: "staged", head: "node_9" } });
    const body = await (await chat().request(`/threads/${t}/messages`)).json() as { messages: Array<{ payload: unknown }> };
    expect(body.messages[0]?.payload).toEqual({ kind: "thinking", turnId: "turn_a", ended: "staged", head: "node_9" });
  });
});
