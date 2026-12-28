import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shorts } from "@api/shorts.ts";
import { youtube } from "@api/youtube.ts";
import { shortsCommand } from "@cli/shorts-command.ts";
import { youtubeCommand } from "@cli/youtube-command.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { signedOut } from "@shared/youtube/api.ts";
import { mockChannel } from "@shared/youtube/mock-channel.ts";

/** Both commands and both pages' routes on one small made-up episode. YouTube is the made-up one, or nobody's. */
const root = mkdtempSync(join(tmpdir(), "channel-")), channel = join(root, "channel.yaml"), dir = join(root, "episodes", "tale-1");
const say = (s: number, line: string) => line.split(" ").map((word, i) => ({ word, startMs: s * 1000 + i * 400, endMs: s * 1000 + i * 400 + 400 }));
const words = [...say(2, "stop thief"), ...say(22, "ha ha ha"), ...say(30, "you again"), ...say(46, "stop thief"), ...say(52, "take it all"), ...say(66, "who is best"), ...say(75, "the thief is"), ...say(82, "tell us")];
const hear = () => Promise.resolve(words), find = (_f: string, times: ReadonlyArray<number>) => Promise.resolve(times.map(() => ({ faces: [{ x: 160, w: 60 }], people: [] })));
const deps = { channel, hear, find, say: () => {} };
beforeAll(async () => {
  mkdirSync(join(dir, "final"), { recursive: true });
  writeFileSync(channel, "name: Test Channel\nepisodes: episodes\nlanguage: en\nplaylists: { episodes: Tales, shorts: Tale Shorts }\n");
  writeFileSync(join(dir, "PLAN.md"), "| # | Scene | What happens | Mood |\n|---|---|---|---|\n| 0 | Hook | x | tense |\n| 1 | Tree | he laughs | funny |\n| 2 | Thief | x | tense |\n| 3 | The riddle | x | witty |\n| 4 | Your answer | x | playful |\n");
  writeFileSync(join(dir, "SCENE-3.md"), "| # | Voice | Line |\n|---|---|---|\n| 1 | Bob | Who is best? |\n| 2 | Jon | The thief is! |\n");
  writeFileSync(join(dir, "final", "youtube.md"), "## Title\nTales | The Thief\n\n## Description\nA tale.\n\n## Chapters\n00:00 Hook\n00:20 Tree\n00:45 Thief\n01:05 The riddle\n01:20 Your answer\n\n## Tags\ntale, a thief\n");
  const { path } = await resolveFfmpeg();
  await runOrThrow(path, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=90", "-f", "lavfi", "-i", "sine=f=300:d=90", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", join(dir, "final", "tale-1.mp4")]);
  await runOrThrow(path, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=64x36", "-frames:v", "1", join(dir, "final", "thumbnail.jpg")]);
});
afterAll(() => { rmSync(root, { recursive: true, force: true }); });
const yt = async (line: string, door: Parameters<typeof youtubeCommand>[1] = { door: { yt: signedOut, mode: "signed-out" } }) => await youtubeCommand(line.split(" "), { channel, ...door });

describe("avs shorts", () => {
  test("plan, edit, refuse, and a plan that was edited is not made again", async () => {
    const plan = await shortsCommand(["plan", "tale-1"], deps);
    expect(plan.code).toBe(0);
    expect(plan.out).toMatch(/hook .*\nriddle .*\nfunny/u);
    expect((await shortsCommand(["edit", "tale-1", "funny", "--from", "0:21", "--to", "0:23", "--title", "Two\\nlines"], deps)).code).toBe(0);
    expect((await shortsCommand(["plan", "tale-1"], deps)).out).toContain("funny    2.0 s   00:21-00:23   Two lines");
    for (const [bad, why] of [["--from 0:10 --to 1:20", "under 60"], ["--from 1:x", "not a time"], ["--from 1:25 --to 1:40", "episode is 90"]] as const) {
      const r = await shortsCommand(["edit", "tale-1", "funny", ...bad.split(" ")], deps);
      expect(r.code).not.toBe(0);
      expect(r.out).toContain(why);
    }
    expect((await shortsCommand(["edit", "tale-1", "--link", "https://youtu.be/abc"], deps)).code).toBe(0);
    expect(readFileSync(join(dir, "shorts", "shorts.md"), "utf8")).toContain("Watch the full story: https://youtu.be/abc");
  });
  test("make: the size, length and loudness measured on the file; a file it did not make is left", async () => {
    const out = join(dir, "shorts", "short-3-funny.mp4");
    writeFileSync(out, "by hand");
    expect((await shortsCommand(["make", "tale-1", "funny"], deps)).out).toContain("was not made by this");
    expect(readFileSync(out, "utf8")).toBe("by hand");
    const made = await shortsCommand(["make", "tale-1", "funny", "--force"], deps);
    expect(made.out).toContain("ok   funny: 2.0 s, 1080x1920, -1");
    expect(existsSync(join(dir, "shorts", "short-3-funny.contact.jpg"))).toBe(true);
  });
  test("an episode that is not there", async () => { expect((await shortsCommand(["plan", "nope"], deps)).out).toContain("there is tale-1"); });
});

describe("avs youtube, a dry run of every command", () => {
  test("signed out, --confirm changes nothing: each says what it would send", async () => {
    for (const [line, has] of [
      ["upload tale-1 --confirm", 'upload "Tales | The Thief", private'], ["upload tale-1/funny --confirm --public", '#shorts", public'],
      ["playlists", "GET /youtube/v3/playlists"], ["playlists create New --confirm", 'make the playlist "New", private'], ["playlists add Tales --videos abcdef --confirm", "POST /youtube/v3/playlistItems"],
      ["playlists remove Tales --videos abcdef", "DELETE /youtube/v3/playlistItems"], ["playlists order Tales --videos abcdef", "PUT /youtube/v3/playlistItems"], ["playlists visibility Tales --privacy public", "PUT /youtube/v3/playlists"],
      ["tidy --keep-top 25 --confirm", "leave the top 25"], ["stats abcdef", "GET /youtube/v3/videos"],
    ] as const) {
      const r = await yt(line);
      expect(`${line}: ${r.out}`).toContain(has);
      expect(r.out).toContain("Nothing was sent");
      expect(r.code).toBe(0);
    }
    expect(existsSync(join(dir, "published.json"))).toBe(false);
  });
  test("what goes up, whole: Private, Hindi or English as the channel, not for kids, with its chapters", async () => {
    const { out } = await yt("upload tale-1 --altered no");
    for (const has of ['"privacyStatus": "private"', '"selfDeclaredMadeForKids": false', '"defaultLanguage": "en"', '"containsSyntheticMedia": false', "A tale.\\n\\n00:00 Hook\\n00:20 Tree", '"a thief"', "thumbnails/set", 'to "Tales"', "End screens"]) expect(out).toContain(has);
    expect((await yt("upload tale-1")).out).not.toContain("containsSyntheticMedia");
  });
  test("a Short with no episode link yet goes up without the line for it", async () => {
    const file = join(dir, "shorts", "shorts.yaml"), was = readFileSync(file, "utf8");
    writeFileSync(file, was.replace(/^link:.*\n/mu, ""));
    const { out } = await yt("upload tale-1/funny");
    writeFileSync(file, was);
    expect(out).toContain('"description": "Tales | The Thief"');
  });
  test("signed in, still a dry run until --confirm; then once and never twice, and the Shorts link to it", async () => {
    const made = mockChannel(), door = { door: { yt: made, mode: "mock" as const } };
    expect((await yt("upload tale-1", door)).out).toContain("Add --confirm");
    expect(made.sent).toEqual([]);
    const up = await yt("upload tale-1 --confirm", door);
    expect(up.out).toContain("episode is up, private");
    expect(up.out).toContain('"Tales", which was made and is private');
    expect(readFileSync(join(dir, "shorts", "shorts.yaml"), "utf8")).toContain("https://youtu.be/mockNew1");
    const n = made.sent.length;
    expect((await yt("upload tale-1 --confirm", door)).out).toContain("up already");
    expect(made.sent).toHaveLength(n);
  });
  test("an upload whose thumbnail fails is finished by the next run, not sent again", async () => {
    const made = mockChannel();
    const bad = { ...made, send: (w: Parameters<typeof made.send>[0]) => (w.path.endsWith("thumbnails/set") ? Promise.reject(new Error("no")) : made.send(w)) };
    expect((await yt("upload tale-1 --again --confirm", { door: { yt: bad, mode: "mock" } })).out).toContain("the thumbnail was not done");
    await yt("upload tale-1 --confirm", { door: { yt: made, mode: "mock" } });
    expect(made.sent.filter((w) => w.upload === true)).toHaveLength(1);
    expect(made.sent.at(-1)!.path).toEndWith("thumbnails/set");
  });
  test("playlists: order, take out, and a visibility that keeps the description", async () => {
    const made = mockChannel(), door = { door: { yt: made, mode: "mock" as const } }, old = () => made.lists[1]!.items.map((i) => i.video);
    await yt("playlists order PLmockOld --videos mockShort03,mockShort01 --confirm", door);
    expect(old()).toEqual(["mockShort03", "mockShort01", "mockShort02"]);
    await yt("playlists remove PLmockOld --videos mockShort01 --confirm", door);
    expect(old()).toEqual(["mockShort03", "mockShort02"]);
    await yt("playlists visibility PLmockEpisodes --privacy unlisted --confirm", door);
    expect(made.lists[0]).toMatchObject({ privacy: "unlisted", description: "In order" });
    expect((await yt("playlists remove PLmockOld --videos notthere --confirm", door)).out).toContain("Nothing was changed");
  });
  test("tidy and its undo", async () => {
    const made = mockChannel(), door = { door: { yt: made, mode: "mock" as const } };
    expect((await yt("tidy --keep-top 10 --confirm", door)).out).toContain("2 set to Unlisted");
    expect((await yt("tidy --undo --confirm", door)).out).toContain("2 set to Public");
    expect((await yt("tidy", door)).code).toBe(2);
  });
  test("what is done by hand", async () => { for (const w of ["Pin a comment", "End screens", "Automatic dubbing", "Home tab", "Collaborators", "name and handle"]) expect((await yt("by-hand")).out).toContain(w); });
});

describe("the pages' routes", () => {
  const made = mockChannel(), app = youtube({ channel, door: () => ({ yt: made, mode: "mock" }) });
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => await app.request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  test("another web page cannot reach the channel", async () => {
    const ask = { change: { op: "create", title: "x" }, confirmed: true };
    for (const h of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { host: "evil.example" }]) expect((await post("/youtube/playlists", ask, h)).status).toBe(403);
    expect(made.sent).toEqual([]);
    expect((await post("/youtube/playlists", ask, { origin: "http://127.0.0.1:4321", host: "127.0.0.1:4321" })).status).toBe(200);
  });
  test("a change only says what it would do until it is confirmed", async () => {
    const n = made.sent.length, r = await (await post("/youtube/playlists", { change: { op: "add", playlist: "PLmockOld", videos: ["mockShort09"] } })).json() as { would: string[] };
    expect(r.would).toEqual(['add mockShort09 to "Old Shorts"']);
    expect(made.sent).toHaveLength(n);
  });
  test("tidy changes only what was on the list that was seen", async () => {
    const seen = await (await post("/youtube/tidy", { keepTop: 9 })).json() as { go: Array<{ id: string }> };
    expect(seen.go).toHaveLength(3);
    expect((await post("/youtube/tidy", { keepTop: 9, confirmed: true })).status).toBe(400);
    const n = made.sent.length;
    await post("/youtube/tidy", { keepTop: 9, go: [seen.go[0]!.id, "mockShort07"], confirmed: true });
    expect(made.sent.slice(n).map((w) => (w.body as { id: string }).id)).toEqual([seen.go[0]!.id]);
  });
  test("the Shorts page: three cards, a change, and no path in a name", async () => {
    const page = shorts({ ...deps, busy: () => false }), get = async (p: string) => await page.request(`http://localhost${p}`);
    const v = await (await get("/episodes-made/tale-1/shorts")).json() as { shorts: Array<{ id: string; made?: object }> };
    expect(v.shorts.map((s) => [s.id, s.made !== undefined])).toEqual([["hook", false], ["riddle", false], ["funny", true]]);
    expect((await get("/episodes-made/tale-1/shorts/funny/video")).status).toBe(200);
    expect((await get("/episodes-made/..%2F..%2Fetc/shorts")).status).toBe(400);
    const change = await page.request("http://localhost/episodes-made/tale-1/shorts/hook", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "New", parts: [{ from: 46, to: 54 }] }) });
    expect(await change.json()).toMatchObject({ shorts: [{ title: "New", seconds: 8 }, {}, {}] });
    expect((await shorts({ ...deps, busy: () => true }).request("http://localhost/episodes-made/tale-1/shorts/make", { method: "POST" })).status).toBe(409);
  });
});
