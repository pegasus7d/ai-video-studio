import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onPaper, YouTubeError } from "@shared/youtube/api.ts";
import { mockChannel } from "@shared/youtube/mock-channel.ts";
import { applyTidy, guard, planTidy, readSaved, savedLists, undoTidy } from "@shared/youtube/tidy.ts";
import { channelVideos, seconds, type Video } from "@shared/youtube/videos.ts";

const dir = mkdtempSync(join(tmpdir(), "tidy-"));
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
const privacy = (yt: ReturnType<typeof mockChannel>) => Object.fromEntries(yt.videos.map((v) => [v.id, v.status["privacyStatus"]]));
const short = (id: string, views: number, more: Partial<Video> = {}): Video => ({ id, title: id, views, privacy: "public", publishedAt: "", kind: "short", status: {}, ...more });

describe("which stay", () => {
  test("the top N by views and those named; long, private and unsure videos are never on the list", async () => {
    const plan = planTidy(await channelVideos(mockChannel()), { keepTop: 3, keep: ["mockShort01"] });
    expect(plan.keep.map((v) => v.id)).toEqual(["mockShort07", "mockShort06", "mockShort12", "mockShort01"]);
    expect(plan.go).toHaveLength(8);
    expect(plan.unsure.map((v) => v.id)).toEqual(["mockUnsure01"]);
    expect(plan.go.map((v) => v.id)).not.toContain("mockEpisode1");
    expect(plan.go.map((v) => v.id)).not.toContain("mockHidden01");
  });
  test("a tie is settled the same way every time", () => {
    expect(planTidy([short("bbbbbb", 5), short("aaaaaa", 5)], { keepTop: 1 }).keep[0]!.id).toBe("aaaaaa");
  });
  test("keeping none, and a mistyped id to keep, are refused", () => {
    expect(() => planTidy([], { keepTop: 0 })).toThrow("1 or more");
    expect(() => planTidy([short("aaaaaa", 1)], { keepTop: 1, keep: ["typo"] })).toThrow("Nothing was changed");
  });
  test("a length YouTube writes", () => { expect([seconds("PT1M5S"), seconds("PT45S"), seconds("P1DT1H"), seconds("x")]).toEqual([65, 45, 90_000, undefined]); });
});

describe("the guard", () => {
  test("a kept id in the plan's own list stops it before the first write", async () => {
    const yt = mockChannel(), v = short("mockShort07", 1);
    await expect(applyTidy(yt, { keep: [v], go: [short("mockShort01", 0), v], unsure: [] }, { dir })).rejects.toThrow("list to keep");
    expect(yt.sent).toEqual([]);
  });
  test("by itself", () => { expect(() => guard("a", new Set(["a"]))).toThrow("stopped"); });
});

describe("apply and undo", () => {
  test("the list is saved first, the rest of the status is sent back, and undo restores every one", async () => {
    const yt = mockChannel(), before = privacy(yt), plan = planTidy(await channelVideos(yt), { keepTop: 5 });
    const done = await applyTidy(yt, plan, { dir });
    expect(done.done).toHaveLength(7);
    expect(yt.sent.every((w) => !plan.keep.some((k) => k.id === (w.body as { id: string }).id))).toBe(true);
    expect((yt.sent[0]!.body as { status: object }).status).toEqual({ privacyStatus: "unlisted", embeddable: true, publicStatsViewable: false, license: "youtube", selfDeclaredMadeForKids: false });
    const saved = readSaved(done.file!);
    expect(saved.videos.map((v) => v.id)).toEqual(plan.go.map((v) => v.id));
    const back = await undoTidy(yt, saved);
    expect([back.done.length, back.skipped]).toEqual([7, []]);
    expect(privacy(yt)).toEqual(before);
  });
  test("undo leaves alone what somebody made Private since", async () => {
    const yt = mockChannel(), done = await applyTidy(yt, planTidy(await channelVideos(yt), { keepTop: 11 }), { dir, now: new Date("2027-01-01") });
    yt.videos.find((v) => v.id === done.done[0])!.status["privacyStatus"] = "private";
    expect((await undoTidy(yt, readSaved(done.file!))).skipped).toEqual([done.done[0]!]);
  });
  test("a dry run sends and saves nothing", async () => {
    const yt = mockChannel(), paper = onPaper(yt), n = readdirSync(dir).length;
    await applyTidy(paper, planTidy(await channelVideos(yt), { keepTop: 5 }));
    expect([paper.writes.length, yt.sent.length, readdirSync(dir).length]).toEqual([7, 0, n]);
  });
  test("the day's calls used up: it stops, says what is left, and undo still has the whole list", async () => {
    const yt = mockChannel();
    let n = 0;
    const tired = { ...yt, send: (w: Parameters<typeof yt.send>[0]) => (++n > 2 ? Promise.reject(new YouTubeError(403, "quotaExceeded", "used up")) : yt.send(w)) };
    const done = await applyTidy(tired, planTidy(await channelVideos(yt), { keepTop: 5 }), { dir, now: new Date("2027-02-01") });
    expect([done.done.length, done.left.length, done.stopped]).toEqual([2, 5, "used up"]);
    expect(readSaved(savedLists(dir).at(-1)!).videos).toHaveLength(7);
  });
});
