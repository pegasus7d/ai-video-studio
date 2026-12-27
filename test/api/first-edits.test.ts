import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TimelineV2 } from "@core/timeline.ts";
import { withStaged } from "@api/film-of.ts";
import { footageAsk } from "@api/footage-ask.ts";
import { editWhenMade } from "@api/edit-turn.ts";
import { createDb } from "@core/db/client.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { pathToNode } from "@api/edit-graph.ts";
import * as live from "@api/live.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/**
 * What a "join these" message asks for besides the join is done to the film as soon as there is
 * one, and rendered: thr_my5ph4ilud5k got the bare join and a card that said "thinking".
 */
const SAID = "Join these two clips as a conversation: Juno's line first, then Pim's reply. Trim the dead air, and let Pim's voice start just before the cut.";
const NAMES = ["juno-line.mp4", "pim-reply.mp4"];
const word = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });
/** The film that chat made, as it was measured. */
const joined = buildFootage({ canvas: { width: 1080, height: 1920, fps: 24 }, assets: { "clip-0000": "a", "clip-0001": "b" }, clips: [
  { assetId: "clip-0000", name: NAMES[0], durationMs: 5875, hasAudio: true, words: [word("Pim,", 0, 640), word("this.", 980, 1300), word("Pim,", 3980, 4620), word("this.", 4940, 5260)], measured: { speech: { startMs: 4360, endMs: 5360 }, live: { startMs: 0, endMs: 5875 } } },
  { assetId: "clip-0001", name: NAMES[1], durationMs: 5875, hasAudio: true, words: [word("Wait,", 3800, 4280), word("is", 4440, 4600), word("it", 4600, 4700), word("deep", 4700, 4940), word("enough?", 4940, 5220)], measured: { speech: { startMs: 4000, endMs: 5260 }, live: { startMs: 0, endMs: 5875 } } },
] });

const home = process.cwd(), dir = mkdtempSync(join(tmpdir(), "avs-first-"));
beforeAll(() => { process.chdir(dir); mkdirSync("artifacts"); });
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });
const staged = (run: string, head: string | undefined): TimelineV2 =>
  (head === undefined ? joined : withStaged(joined, pathToNode(editNodesFor(createDb(join("artifacts", "manifest.db")), run), head))) as TimelineV2;

/** Runs the follow-up on a film that is made; what the chat says, what was rendered, what a model was asked. */
async function follow(run: string, then: string, render?: (id: string) => { status: 202 | 409; body: Record<string, unknown> }) {
  live.begin(run, []); live.finish(run, "done", []);
  const said: Record<string, unknown>[] = [], rendered: string[] = [], asked: string[] = [];
  await editWhenMade(run, then, "footage", (p) => said.push(p), {
    filmAt: (r, h) => staged(r.replace(/-b$/u, ""), h),
    render: async (r, node) => { rendered.push(node); live.begin(`${r}-b`, []); live.finish(`${r}-b`, "done", []); return render?.(r) ?? { status: 202, body: { kind: "run", runId: `${r}-b` } }; },
    ask: async (t) => { asked.push(t.instruction); return { status: 202, body: { kind: "thinking", turnId: "t" } }; },
  });
  return { said, rendered, asked, film: staged(run, rendered[0]) };
}

describe("the first edits of a joined film", () => {
  test("the owner's sentence: only the edits are left for after the join, and no model is needed for them", async () => {
    const ask = footageAsk({ text: SAID, attachments: NAMES, hasRun: false, busy: false });
    expect(ask).toMatchObject({ kind: "film", clips: NAMES, ops: [] });
    const { said, rendered, asked, film } = await follow("run_a", ask?.kind === "film" ? ask.rest : "");
    expect(asked).toEqual([]);
    expect(rendered).toHaveLength(1);
    expect(said).toMatchObject([{ kind: "run", runId: "run_a-b" }]);
    const shots = film.segments[0]!.shots, [juno] = shots, pim = shots.at(-1);
    // Her pause between the two lines is out too: two pieces of her, then him.
    expect(shots.map((s) => s.id.split(".")[0])).toEqual(["clip-0000", "clip-0000", "clip-0001"]);
    expect(film.segments[0]!.durationMs).toBeLessThan(5500);
    // Pim is heard before he is seen, and not three seconds into his clip.
    const voice = film.audio.find((a) => a.linkId === "clip-0001-v")!;
    expect(pim!.startMs - voice.startMs).toBe(250);
    expect(voice.inMs).toBeGreaterThan(3800);
    expect(juno!.durationMs).toBeLessThan(5875);
  });

  test("an edit that cannot be done is said, and the others are still made", async () => {
    // Juno talks up to the cut, so nobody can be heard over her end.
    const { said, rendered } = await follow("run_b", "let Juno's voice start just before the cut, trim the dead air");
    expect(rendered).toHaveLength(1);
    expect(said[0]).toMatchObject({ kind: "refused", reason: expect.stringContaining("first clip") });
    expect(said[1]).toMatchObject({ kind: "run" });
  });

  test("what the words do not settle goes to the model alone, on the film as edited", async () => {
    const { asked, rendered } = await follow("run_c", "trim the dead air, make it feel warmer");
    expect(rendered).toHaveLength(1);
    expect(asked).toEqual(["make it feel warmer"]);
  });

  test("when another render has the machine, the edits stay staged and the chat says so", async () => {
    const { said } = await follow("run_d", "trim the dead air", () => ({ status: 409, body: { kind: "refused", error: "busy" } }));
    expect(said).toMatchObject([{ kind: "staged", head: expect.any(String) }]);
  });
});
