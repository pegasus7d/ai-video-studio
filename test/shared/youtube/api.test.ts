import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Fetch, httpYouTube, signedOut } from "@shared/youtube/api.ts";
import { keyFrom, signIn, signInState, signOut } from "@shared/youtube/sign-in.ts";

/** YouTube is never called here: `fetch` is a stand-in, and so is Google's sign-in page. */
const dir = mkdtempSync(join(tmpdir(), "yt-"));
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
const SECRET = ["ACCESS-aaa", "REFRESH-bbb", "CLIENT-ccc"];
const client = (): void => writeFileSync(join(dir, "youtube-client.json"), JSON.stringify({ installed: { client_id: "me", client_secret: SECRET[2] } }));
const google: Fetch = () => Promise.resolve(Response.json({ access_token: SECRET[0], refresh_token: SECRET[1], expires_in: 3600 }));

describe("a key", () => {
  test("signing in: PKCE, our own answer only, a file nobody else can read, and no key in what is printed", async () => {
    const out: string[] = [], outs = (["log", "error", "warn", "info"] as const).map((k) => spyOn(console, k).mockImplementation((...a: unknown[]) => { out.push(a.join(" ")); }));
    const streams = [process.stdout, process.stderr].map((s) => spyOn(s, "write").mockImplementation((t: unknown) => { out.push(String(t)); return true; }));
    try {
      await expect(signIn(() => {}, { dir })).rejects.toThrow("Desktop app");
      client();
      expect(signInState(dir)).toBe("signed-out");
      let asked = "";
      await signIn((url) => {
        asked = url;
        const q = new URL(url).searchParams, back = q.get("redirect_uri")!;
        void fetch(`${back}/?state=wrong&code=stolen`).then(async (r) => { expect(r.status).toBe(400); await fetch(`${back}/?state=${q.get("state")}&code=good`); });
      }, { dir, fetcher: async (url, init) => { expect(String(init?.body)).toContain("code=good"); expect(String(init?.body)).toContain("code_verifier="); return await google(url, init); } });
      expect(asked).toContain("code_challenge_method=S256");
      expect(statSync(join(dir, "youtube-key.json")).mode & 0o777).toBe(0o600);
      for (const s of SECRET) { expect(asked).not.toContain(s); expect(out.join("\n")).not.toContain(s); }
    } finally { for (const s of [...outs, ...streams]) s.mockRestore(); }
  });
  test("is renewed when it ends, and the lasting one is kept", async () => {
    const file = join(dir, "youtube-key.json");
    writeFileSync(file, JSON.stringify({ refresh: SECRET[1], access: "old", until: Date.now() }));
    const token = keyFrom({ dir, fetcher: () => Promise.resolve(Response.json({ access_token: "new", expires_in: 3600 })) });
    expect(await token()).toBe("new");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ refresh: SECRET[1], access: "new" });
  });
  test("no refusal and no broken file repeats a key", async () => {
    const said = async (p: Promise<unknown>): Promise<string> => await p.then(() => "", (e: unknown) => `${String(e)} ${Bun.inspect(e)}`);
    writeFileSync(join(dir, "youtube-key.json"), JSON.stringify({ refresh: SECRET[1], access: SECRET[0], until: 0 }));
    const all = [
      await said(keyFrom({ dir, fetcher: () => Promise.resolve(Response.json({ error: `bad ${SECRET[1]}` }, { status: 400 })) })()),
      await said(httpYouTube(() => Promise.resolve(SECRET[0]!), () => Promise.resolve(Response.json({ error: { message: "no", errors: [{ reason: "forbidden" }] } }, { status: 403 }))).get("/youtube/v3/videos", {})),
    ];
    writeFileSync(join(dir, "youtube-key.json"), `{"refresh":"${SECRET[1]}" oops`);
    all.push(await said(keyFrom({ dir })()));
    for (const a of all) { expect(a).not.toBe(""); for (const s of SECRET) expect(a).not.toContain(s); }
  });
  test("signing out deletes it, even when Google cannot be reached", async () => {
    expect(await signOut({ dir, fetcher: () => Promise.reject(new Error("offline")) })).toBe(true);
    expect(existsSync(join(dir, "youtube-key.json"))).toBe(false);
    expect(await signOut({ dir })).toBe(false);
  });
});

describe("the calls", () => {
  const token = () => Promise.resolve("k"), film = join(dir, "film.mp4");
  writeFileSync(film, "0123456789");
  const upload = { method: "POST" as const, path: "/youtube/v3/videos", query: { part: "snippet" }, body: { a: 1 }, file: film, upload: true, says: "" };
  test("an upload that breaks off goes on from the byte YouTube has", async () => {
    const calls: Array<{ range: string | null; body: string }> = [];
    let n = 0;
    const got = await httpYouTube(token, async (_url, init) => {
      const h = new Headers(init?.headers);
      if (init?.method === "POST") return new Response(null, { headers: { location: "https://upload.googleapis.com/x" } });
      calls.push({ range: h.get("content-range"), body: init?.body === undefined ? "" : await new Response(init.body as Blob).text() });
      n++;
      if (n === 1) throw new Error("line dropped");
      return n === 2 ? new Response(null, { status: 308, headers: { range: "bytes=0-3" } }) : Response.json({ id: "vid" }, { status: 201 });
    }, () => Promise.resolve()).send(upload);
    expect(got["id"]).toBe("vid");
    expect(calls).toEqual([{ range: null, body: "0123456789" }, { range: "bytes */10", body: "" }, { range: "bytes 4-9/10", body: "456789" }]);
  });
  test("the file goes nowhere but Google", async () => {
    await expect(httpYouTube(token, () => Promise.resolve(new Response(null, { headers: { location: "https://evil.example/x" } }))).send(upload)).rejects.toThrow("no address");
  });
  test("used-up calls are said in plain words", async () => {
    const yt = httpYouTube(token, () => Promise.resolve(Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 })));
    await expect(yt.get("/youtube/v3/videos", {})).rejects.toThrow("tomorrow");
  });
  test("signed out, nothing can be sent", async () => { await expect(signedOut.send(upload)).rejects.toThrow("not signed in"); });
});
