import { afterEach, describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EpisodePanel } from "@/components/episode-panel";

/** An episode in the workflow panel (ADR 0056): its plan, each scene and the join, as steps; a scene opens on its shots. */
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const shot = (over: object) => ({ id: "01", kind: "TALK", picture: "betaal-face", moves: "he grins", voice: "Bob", emotion: "happy", intensity: 1, line: "राजा, तुम बोले!", keys: [], sounds: [], ...over });
const scene = (over: object) => ({ n: 7, name: "The truth", part: "story", place: "chamber", mood: "quiet", state: "not made", making: false, cost: "about 1.0 units", problems: [], shots: [shot({}), shot({ id: "02", kind: "STILL", voice: undefined, line: undefined, emotion: undefined })], ...over });
const view = (over: object = {}) => ({
  id: "ep-1", title: "The Midnight Promise", next: 7, joining: false, emotions: ["laughing", "sad", "happy"], voices: [{ id: "Bob", name: "Bob", says: "a man, playful" }, { id: "Sam", name: "Sam", says: "a man, warm" }],
  pictures: { "betaal-face": { hash: "abc", approved: false } }, scenes: [scene({}), scene({ n: 12, name: "The riddle", part: "riddle", state: "made", film: { videoPath: "/x/artifacts/s.mp4", durationMs: 61_000, lufs: -16, findings: [{ level: "look", atMs: 2000, shot: 10, what: "he does not grin" }] } })], ...over,
});
function serve(answer: (url: string, body?: Record<string, unknown>) => { status?: number; json: unknown } | undefined = () => undefined) {
  const calls: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as Record<string, unknown>;
    if (init?.method === "POST") calls.push({ url: String(url), body });
    const own = answer(String(url), body);
    if (own !== undefined) return Response.json(own.json, { status: own.status ?? 200 });
    return Response.json(String(url) === "/api/episodes" ? { episodes: [{ id: "ep-1", title: "The Midnight Promise" }] } : view());
  }) as unknown as typeof fetch;
  return calls;
}
const opened = async () => { render(<EpisodePanel version={0} />); fireEvent.click(await screen.findByRole("button", { name: /Scene 7/u })); await screen.findByLabelText("Line of shot 01"); };

describe("the episode panel", () => {
  test("each scene and the join are steps, in plain words", async () => {
    serve();
    render(<EpisodePanel version={0} />);
    expect(await screen.findByRole("button", { name: /Scene 7.*The truth.*not made/u })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Scene 12.*The riddle.*made.*1:01/u })).toBeTruthy();
    expect((screen.getByRole("button", { name: /Join/u }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).toMatch(/1 of 2 scenes made/u);
  });
  test("a line changed by hand is sent as one op, and nothing else is", async () => {
    const calls = serve();
    await opened();
    const line = screen.getByLabelText("Line of shot 01");
    fireEvent.change(line, { target: { value: "राजा, बोले!" } });
    fireEvent.blur(line);
    fireEvent.change(screen.getByLabelText("Feeling of shot 01"), { target: { value: "sad" } });
    const keys = screen.getByLabelText("Key words of shot 01");
    fireEvent.change(keys, { target: { value: "राजा, बोले" } });
    fireEvent.blur(keys);
    await waitFor(() => { expect(calls.length).toBe(3); });
    expect(calls[2]!.body).toEqual({ ops: [{ op: "shot", scene: 7, shot: "01", set: { keys: ["राजा", "बोले"] } }] });
    expect(calls[0]).toEqual({ url: "/api/episodes/ep-1/ops", body: { ops: [{ op: "shot", scene: 7, shot: "01", set: { line: "राजा, बोले!" } }] } });
    expect(calls[1]!.body).toEqual({ ops: [{ op: "shot", scene: 7, shot: "01", set: { emotion: "sad" } }] });
    expect(screen.queryByLabelText("Line of shot 02")).toBeNull();
  });
  test("a picture nobody looked at can be approved where it is seen, with the bytes that were seen", async () => {
    const calls = serve();
    await opened();
    fireEvent.click(screen.getAllByRole("button", { name: "Approve betaal-face" })[0]!);
    await waitFor(() => { expect(calls[0]?.body).toEqual({ ops: [{ op: "approve", picture: "betaal-face", hash: "abc" }] }); });
  });
  test("making asks before it spends, and goes on only after a yes; a refusal is shown", async () => {
    let refuse = false;
    const calls = serve((url, body) => (!url.endsWith("/make") ? undefined : refuse ? { status: 400, json: { error: "Scene 7 is not ready: x." } } : body?.["confirmed"] === true ? { status: 202, json: { says: "s", runId: "run_1" } } : { json: { ask: { says: "Scene 7: at most about 5.0 units", units: 5 } } }));
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Make scene 7" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes, make it" }));
    await waitFor(() => { expect(calls.map((c) => c.body)).toEqual([{ confirmed: false }, { confirmed: true }]); });
    refuse = true;
    fireEvent.click(await screen.findByRole("button", { name: "Make scene 7" }));
    expect(await screen.findByText("Scene 7 is not ready: x.")).toBeTruthy();
  });
  test("a made scene shows its film and what to look at", async () => {
    serve();
    render(<EpisodePanel version={0} />);
    fireEvent.click(await screen.findByRole("button", { name: /Scene 12/u }));
    expect(await screen.findByText(/he does not grin/u)).toBeTruthy();
    expect(document.querySelector("video")?.getAttribute("src")).toContain("/api/file?path=");
  });
  test("with no episode it says how to begin", async () => {
    serve((url) => (url === "/api/episodes" ? { json: { episodes: [] } } : undefined));
    render(<EpisodePanel version={0} />);
    expect(await screen.findByText(/new episode/u)).toBeTruthy();
  });
});
