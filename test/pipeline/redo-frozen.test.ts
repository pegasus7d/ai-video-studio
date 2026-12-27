import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy } from "@core/manifest.ts";
import { EditOp, foldLog } from "@core/edits.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline, type RunOptions } from "@pipeline/run.ts";
import painter from "@providers/video/sdcpp-minimax-h3.ts";

/**
 * A redo takes everything above its stage from the run it redoes, whatever has changed since.
 * It once took it from the cache: a new brain and a painter's version bump later, `redo compose`
 * wrote a finished film's script again and went to paint all its shots, on a GPU paid by the hour.
 */
const dir = mkdtempSync(join(tmpdir(), "redo-frozen-"));
const real = { run: painter.run, isAvailable: painter.isAvailable, version: painter.meta.version };
let painted: string[] = [];
Object.assign(painter, {
  isAvailable: async () => ({ ok: true }),
  async *run(units: Parameters<typeof painter.run>[0]) {
    for (const u of units) {
      painted.push(u.unitId);
      const clipPath = join(dir, `${u.unitId}-${u.inputHash.slice(0, 8)}.mp4`);
      writeFileSync(clipPath, "clip");
      yield { unitId: u.unitId, ok: true, paths: [clipPath], out: { clipPath, durationMs: 4000 } };
    }
  },
});
afterAll(() => {
  Object.assign(painter, { run: real.run, isAvailable: real.isAvailable });
  painter.meta.version = real.version;
  rmSync(dir, { recursive: true, force: true });
});

const db = createDb(join(dir, "m.db"));
const mock = await loadProfile("profiles/mock.yaml");
const format = await loadFormat("formats/demo.yaml");
const profile = { ...mock, route: { ...mock.route, video: ["sdcpp/minimax-h3"] } };
/** The same recipe after an upgrade: every line is spoken at another speed, so nothing below it matches the cache. */
const upgraded = { ...profile, providers: { ...profile.providers, "mock/tts": { wordsPerMinute: 90, sampleRate: 24000 } } };
const go = (runId: string, over: Partial<RunOptions> = {}) => runPipeline({
  db, profile, format, projectId: "p", runId, workDir: join(dir, "w"), artifactsDir: join(dir, "art"),
  seed: 0, topic: "t", targetMinutes: 1, animate: "hero", ...over,
});
const redo = (stage: string, over: Partial<RunOptions> = {}) => go(`run_${Math.random()}`, { profile: upgraded, fromRun: "first", force: [stage], ...over });
const ids = (rows: ReadonlyArray<{ id: string }> | undefined) => rows?.map((r) => r.id).sort();

painter.meta.version = "1.0.0";
const first = await go("first");
painter.meta.version = "2.0.0";
beforeEach(() => { painted = []; });

describe("redo", () => {
  test("the film to redo has a painted clip", () => {
    expect(first.failed).toEqual([]);
    expect(first.artifacts.get("video")?.length).toBeGreaterThan(0);
  });

  test("takes everything above its stage from that run, though the tools changed since", async () => {
    const r = await redo("compose");
    expect([r.failed, painted]).toEqual([[], []]);
    for (const stage of ["script", "beats", "tts", "stt", "image", "video"]) expect(ids(r.artifacts.get(stage))).toEqual(ids(first.artifacts.get(stage)));
    expect(r.artifacts.get("render")).toHaveLength(1);
  });

  test("and so can the redone film be redone", async () => {
    await redo("compose", { runId: "second" });
    expect(artifactsUsedBy(db, "second").filter((a) => a.stage === "video").every((a) => a.reused)).toBe(true);
    expect([(await redo("compose", { fromRun: "second" })).failed, painted]).toEqual([[], []]);
  });

  test("an edit that leaves the clips as they are paints nothing", async () => {
    const r = await redo("compose", { edits: foldLog([EditOp.parse({ op: "title", shot: "shot-0000", text: "Hello" })]) });
    expect([r.failed, painted]).toEqual([[], []]);
  });

  test("an edit that needs a new clip is refused in one line, not painted", async () => {
    const taken = new Set(first.artifacts.get("video")!.map((a) => a.unitId.slice(-4)));
    const other = first.artifacts.get("image")!.map((a) => a.unitId.slice(-4)).find((n) => !taken.has(n))!;
    const r = await redo("compose", { edits: foldLog([EditOp.parse({ op: "animate", shot: `shot-${other}` })]) });
    expect(painted).toEqual([]);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]).toMatchObject({ stage: "video" });
    expect(r.failed[0]!.error).toBe(`not painted: video-${other} would be made again by sdcpp/minimax-h3, which costs GPU units. To pay for it: avs redo video --from-run first`);
  });

  test("a clip whose file is gone is refused too, even where the film may ship without clips", async () => {
    const lost = await go("lost", { projectId: "q" });
    rmSync(lost.artifacts.get("video")![0]!.paths[0]!);
    painted = [];
    const r = await redo("compose", { projectId: "q", fromRun: "lost", profile: { ...upgraded, route: { ...upgraded.route, video: ["sdcpp/minimax-h3", "none"] } } });
    expect(painted).toEqual([]);
    expect(r.failed.map((f) => f.stage)).toEqual(["video"]);
    await go("again"); // the file is shared by content: put it back
  });

  test("a tool above the stage that was set again by hand does run again, and what it changes may not cost money", async () => {
    const r = await redo("compose", { set: ["mock/tts"] });
    expect(painted).toEqual([]);
    expect(ids(r.artifacts.get("tts"))).not.toEqual(ids(first.artifacts.get("tts")));
    expect(r.failed.map((f) => f.stage)).toEqual(["video"]);
  });

  test("naming the paid stage is how it is paid for", async () => {
    const r = await redo("video");
    expect(r.failed).toEqual([]);
    expect(painted.length).toBe(first.artifacts.get("video")!.length);
    expect(ids(r.artifacts.get("tts"))).toEqual(ids(first.artifacts.get("tts")));
  });

  test("a clip whose tool was removed from the studio since stays in the film; one the recipe turned off does not", async () => {
    const off = { ...upgraded, route: { ...upgraded.route, video: ["none"] } };
    expect((await redo("compose", { profile: off })).artifacts.get("video") ?? []).toEqual([]);
    const id = painter.meta.id;
    painter.meta.id = "sdcpp/no-longer-named-so";
    try {
      const r = await redo("compose", { profile: off });
      expect([r.failed, painted]).toEqual([[], []]);
      expect(ids(r.artifacts.get("video"))).toEqual(ids(first.artifacts.get("video")));
    } finally { painter.meta.id = id; }
  });

  test("a new run is not a redo: it paints", async () => {
    expect((await go("new", { projectId: "r" })).failed).toEqual([]);
    expect(painted.length).toBeGreaterThan(0);
  });
});
