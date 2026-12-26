import { describe, expect, test } from "bun:test";
import { judgeStills, type Judged } from "@shared/judge-stills.ts";

/**
 * Generate, judge, regenerate (ADR 0036). `bad` says which draws of a unit fail, by the
 * attempt they were made in, so a test reads as the film does.
 */
const units = (n: number) => Array.from({ length: n }, (_, i) => ({
  unitId: `image-000${i}`, inputHash: `h${i}`, seed: 10 + i, input: { prompt: `shot ${i}. look`, width: 720, height: 1280 },
}));
const run = async (n: number, bad: Record<string, string[][]>, opts: { plates?: number[]; batch?: number; judge?: "throws" | "fails"; draw?: "fails-on-retry" } = {}) => {
  const log: string[] = [];
  const notes: string[] = [];
  const drawn: Array<{ unitId: string; seed: number; prompt: string; inputHash: string }> = [];
  const asked: Array<Record<string, unknown>> = [];
  const out = [];
  const tries = new Map<string, number>();
  const generate = async function* (batch: ReturnType<typeof units>) {
    log.push(`draw ${batch.length}`);
    for (const u of batch) {
      const t = (tries.get(u.unitId) ?? 0) + 1;
      tries.set(u.unitId, t);
      drawn.push({ unitId: u.unitId, seed: u.seed, prompt: u.input.prompt, inputHash: u.inputHash });
      if (opts.draw === "fails-on-retry" && t > 1) yield { unitId: u.unitId, ok: false as const, error: "sidecar died" };
      else yield { unitId: u.unitId, ok: true as const, paths: [`/${u.unitId}-${t}.png`], out: { imagePath: `/${u.unitId}-${t}.png`, width: 720, height: 1280 } };
    }
  };
  const judge = async (unitId: string, q: Record<string, unknown>): Promise<Judged> => {
    asked.push({ unitId, ...q });
    if (opts.judge === "fails") throw new Error("ollama 500");
    const problems = bad[unitId]?.[(tries.get(unitId) ?? 1) - 1] ?? [];
    return { seen: "a dove", asked: "an eagle", subject: !problems.includes("subject"), people: false, text: false, problems: problems as never };
  };
  for await (const r of judgeStills(units(n).map((u, i) => (opts.plates?.includes(i) ? { ...u, input: { ...u.input, plate: true } } : u)), {
    generate: generate as never, judge: judge as never, release: async () => { log.push("release judge"); },
    note: (_u, m) => notes.push(m), retries: 2, batch: opts.batch ?? 16,
  })) out.push(r as { unitId: string; ok: boolean; out: { imagePath: string; judged?: { attempts: number; problems: string[] } } });
  return { out, notes, drawn, asked, log };
};

describe("judgeStills", () => {
  test("good stills are drawn once, and carry their verdict", async () => {
    const { out, drawn } = await run(3, {});
    expect(drawn).toHaveLength(3);
    expect(out.map((r) => r.out.judged?.attempts)).toEqual([1, 1, 1]);
  });

  test("a bad still is drawn again with a new seed, and only that one", async () => {
    const { out, drawn } = await run(3, { "image-0001": [["subject"]] });
    expect(drawn.map((d) => d.unitId)).toEqual(["image-0000", "image-0001", "image-0002", "image-0001"]);
    expect(drawn[3]!.seed).not.toBe(drawn[1]!.seed);
    expect(drawn[3]!.prompt).toBe(drawn[1]!.prompt);
    // Its own file: a retry must not overwrite the picture it may lose to.
    expect(drawn[3]!.inputHash).not.toBe(drawn[1]!.inputHash);
    expect(out.find((r) => r.unitId === "image-0001")!.out).toMatchObject({ imagePath: "/image-0001-2.png", judged: { attempts: 2, problems: [] } });
  });

  test("the second retry rewords; two retries is the most; then it is kept, and said", async () => {
    const { out, drawn, notes } = await run(1, { "image-0000": [["subject"], ["subject"], ["subject"]] });
    expect(drawn).toHaveLength(3);
    expect(drawn[2]!.prompt).toContain("an eagle, clearly visible as the main subject");
    expect(out).toHaveLength(1);
    expect(out[0]!.out.judged).toMatchObject({ attempts: 3, problems: ["subject"] });
    expect(notes.at(-1)).toMatch(/^warning: kept after 3 tries: asked for an eagle, shows a dove/u);
  });

  test("the best try is the one kept, not the last", async () => {
    const { out } = await run(1, { "image-0000": [["subject", "text"], ["text"], ["subject", "text"]] });
    expect(out[0]!.out.imagePath).toBe("/image-0000-2.png");
  });

  test("a judge that fails costs the verdict, never the still", async () => {
    const { out, drawn, notes } = await run(2, {}, { judge: "fails" });
    expect(out.map((r) => r.ok)).toEqual([true, true]);
    expect(out[0]!.out.judged).toBeUndefined();
    expect(drawn).toHaveLength(2);
    expect(notes.join("\n")).toContain("not judged");
  });

  test("a retry that cannot be drawn keeps the still there was", async () => {
    const { out } = await run(1, { "image-0000": [["subject"]] }, { draw: "fails-on-retry" });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ ok: true, out: { imagePath: "/image-0000-1.png" } });
  });

  test("later shots are held against the first accepted one, and the shot before", async () => {
    const { asked } = await run(3, { "image-0000": [["subject"], []] });
    // image-0000 failed first, so image-0001 is the film's first accepted shot.
    expect(asked[1]).toMatchObject({ unitId: "image-0001", previous: "/image-0000-1.png" });
    expect(asked[1]!["reference"]).toBeUndefined();
    expect(asked[2]).toMatchObject({ unitId: "image-0002", reference: "/image-0001-1.png", previous: "/image-0001-1.png" });
  });

  test("a plate is judged as one, with nothing to be the same subject as, and is no reference for the others", async () => {
    const { asked } = await run(4, {}, { plates: [0, 2] });
    expect(asked.map((a) => a["plate"])).toEqual([true, undefined, true, undefined]);
    expect(asked.map((a) => a["reference"])).toEqual([undefined, undefined, undefined, "/image-0001-1.png"]);
    expect(asked[2]).toMatchObject({ previous: "/image-0001-1.png" });
  });

  test("one model at a time: the judge is released before anything is drawn again", async () => {
    const { log } = await run(2, { "image-0001": [["text"]] });
    expect(log).toEqual(["draw 2", "release judge", "draw 1", "release judge"]);
  });

  test("a long film is judged in batches, so a kill costs one batch and not the film", async () => {
    const { log } = await run(5, {}, { batch: 2 });
    expect(log.filter((l) => l.startsWith("draw"))).toEqual(["draw 2", "draw 2", "draw 1"]);
  });
});
