import { afterEach, describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChannelPage } from "@/pages/channel-page";
import { ShortsPage } from "@/pages/shorts-page";

/** The channel and the Shorts pages: nothing is sent on the first press. */
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
const serve = (answer: (url: string, body?: Record<string, unknown>) => unknown) => {
  calls.length = 0;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as Record<string, unknown>;
    if (body !== undefined) calls.push({ url: String(url), body });
    const out = answer(String(url), body) as { error?: string };
    return Response.json(out, { status: out.error === undefined ? 200 : 400 });
  }) as unknown as typeof fetch;
};
const pack = { episode: "tale-1", what: "episode", title: "The Thief", description: "A tale.", tags: ["tale"], playlist: "Tales", thumbnail: false, problems: [], notes: [] };
const channel = (mode: string, more = {}) => ({ channel: "Test Channel", mode, packs: [{ ...pack, ...more }], byHand: [{ what: "Pin a comment", where: "on its page" }] });

describe("the Channel page", () => {
  test("Upload shows what will happen, and goes only on the second press; Private unless chosen", async () => {
    serve((u, b) => (u.endsWith("/upload") ? (b!["confirmed"] === true ? { started: true } : { would: ['upload "The Thief", private'] }) : channel("signed-in")));
    render(<ChannelPage />);
    fireEvent.click(await screen.findByText("Upload", { selector: "section button" }));
    await screen.findByText('upload "The Thief", private');
    expect(calls.map((c) => c.body["confirmed"])).toEqual([false]);
    fireEvent.click(screen.getByText("Upload it as Private"));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.body).toEqual({ episode: "tale-1", what: "episode", public: false, confirmed: true });
  });
  test("choosing Public after the list was shown asks again", async () => {
    serve((u) => (u.endsWith("/upload") ? { would: ["upload it"] } : channel("signed-in")));
    render(<ChannelPage />);
    fireEvent.click(await screen.findByText("Upload", { selector: "section button" }));
    await screen.findByText("upload it");
    fireEvent.change(screen.getByLabelText("Who can see it"), { target: { value: "public" } });
    expect(screen.queryByText("Upload it for everyone")).toBeNull();
  });
  test("signed out: the list, and no way to send it", async () => {
    serve((u) => (u.endsWith("/upload") ? { would: ["upload it"] } : channel("signed-out")));
    render(<ChannelPage />);
    fireEvent.click(await screen.findByText("Upload", { selector: "section button" }));
    await screen.findByText("Signed in, this would:");
    expect(screen.queryByText("Upload it as Private")).toBeNull();
    expect(document.body.textContent).toContain("avs youtube signin");
    expect(document.body.textContent).toContain("Pin a comment");
  });
  test("Tidy: which stay and which go, then exactly those", async () => {
    const row = (id: string) => ({ id, title: `Short ${id}`, views: 5 });
    serve((u, b) => (u.endsWith("/tidy") ? (b === undefined ? {} : b["confirmed"] === true ? { says: ["1 Shorts are Unlisted now."] } : { keep: [row("a")], go: [row("b")], unsure: [] }) : channel("mock")));
    render(<ChannelPage />);
    fireEvent.click(await screen.findByText("Tidy"));
    fireEvent.click(screen.getByText("Show me"));
    await screen.findByText("Become Unlisted (1)");
    fireEvent.click(screen.getByText("Make these 1 Unlisted"));
    await screen.findByText("1 Shorts are Unlisted now.");
    expect(calls.at(-1)!.body).toEqual({ keepTop: 25, go: ["b"], confirmed: true });
  });
  test("Stats: the numbers, and where the click-through rate is", async () => {
    serve((u) => (u.includes("/stats/") ? { id: "abcdef", title: "The Thief", publishedAt: "", views: 412, likes: 21, comments: 5 } : channel("signed-in", { url: "https://youtu.be/abcdef" })));
    render(<ChannelPage />);
    fireEvent.click(await screen.findByText("Stats"));
    fireEvent.click(screen.getByText("Show"));
    await screen.findByText("412");
    expect(screen.getAllByText("no report yet")).toHaveLength(2);
    expect(screen.getByText("only in Studio")).toBeTruthy();
  });
});

describe("the Shorts page", () => {
  const short = { id: "hook", title: "Thief", end: "More", parts: [{ from: 272.5, to: 305 }], seconds: 32.5, words: { title: "", description: "", comment: "" } };
  test("a changed time is saved in seconds, and must be saved before it is made", async () => {
    serve((_u, b) => ({ id: "tale-1", title: "Tale", shorts: [{ ...short, ...(b?.["parts"] === undefined ? {} : { parts: b["parts"] }) }] }));
    render(<ShortsPage id="tale-1" />);
    const from = await screen.findByLabelText("The hook: from");
    expect((from as HTMLInputElement).value).toBe("4:32.5");
    fireEvent.change(from, { target: { value: "4:3x" } });
    expect((screen.getByText("Save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(from, { target: { value: "4:40" } });
    expect((screen.getByText("Make") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect((screen.getByText("Make") as HTMLButtonElement).disabled).toBe(false));
    expect(calls[0]).toEqual({ url: "/api/episodes-made/tale-1/shorts/hook", body: { title: "Thief", end: "More", parts: [{ from: 280, to: 305 }] } });
    fireEvent.click(screen.getByText("Make"));
    await waitFor(() => expect(calls.at(-1)!.body).toEqual({ short: "hook" }));
  });
  test("no plan yet: one button", async () => {
    serve(() => ({ id: "tale-1", title: "Tale", shorts: [] }));
    render(<ShortsPage id="tale-1" />);
    await screen.findByText("Choose three moments");
  });
});
