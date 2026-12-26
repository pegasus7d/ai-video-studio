import { describe, expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import hybrid from "@providers/image/hybrid-photo-or-generate.ts";

/**
 * Where a general film's photographs come from: the run, never a fixed folder.
 *
 * hybrid, hybrid-fast and vertical shipped `dir: fixtures/spiderman/images`, so a film
 * about rockets was matched against five Spider-Man portraits — 0 photos, correctly,
 * and a Spider-Man face whenever a beat said "a young man alone". The run's attached
 * images replace the folder (`withFixtureImages`); with none, every image is generated
 * and the log says so once.
 */
describe("general profiles name no photo folder of their own", () => {
  for (const id of ["hybrid", "hybrid-fast", "vertical", "fast-animated", "character", "supplied"]) {
    test(`${id}`, async () => {
      const profile = await loadProfile(`profiles/${id}.yaml`);
      for (const [pid, params] of Object.entries(profile.providers)) {
        expect(`${pid}: ${String((params as { dir?: unknown }).dir ?? "")}`).not.toContain("spiderman");
      }
    });
  }

  test("spiderman keeps its own stills", async () => {
    const profile = await loadProfile("profiles/spiderman.yaml");
    expect(JSON.stringify(profile.providers)).toContain("fixtures/spiderman/images");
  });
});

describe("hybrid/photo-or-generate with no photos", () => {
  test("generates every beat and says so in one note", async () => {
    const notes: string[] = [];
    const generated: string[] = [];
    const generator = {
      meta: { id: "mlx/z-image-turbo" },
      params: { parse: (p: unknown) => p },
      async *run(units: Array<{ unitId: string }>) {
        for (const u of units) { generated.push(u.unitId); yield { unitId: u.unitId, ok: true, paths: [] }; }
      },
    };
    const ctx = {
      providersFor: () => [generator],
      paramsFor: () => ({}),
      report: (_unit: string, message: string) => notes.push(message),
      signal: new AbortController().signal,
    };
    const units = ["image-0000", "image-0001", "image-0002"].map((unitId) => ({ unitId, input: { prompt: "a rocket" } }));
    const params = hybrid.params.parse({ dir: "", match: "embedding" });
    const results = [];
    for await (const r of hybrid.run(units as never, params, ctx as never)) results.push(r);
    expect(results).toHaveLength(3);

    expect(generated).toEqual(["image-0000", "image-0001", "image-0002"]);
    expect(notes.filter((n) => /no photos/u.test(n))).toEqual(
      ["no photos attached to this run: generating all 3 images"],
    );
  });
});

/**
 * The person attached images to the message (run_mxkcsqwb): five rocket photos,
 * then "0 from photos, 10 generated (embedding)" and seventeen minutes of FLUX,
 * because every beat scored under the 0.62 cosine floor. Attached images are not
 * candidates to be judged; they are the film. `useAll` is set by the brief when
 * the run has them.
 */
describe("hybrid/photo-or-generate with attached images (useAll)", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "avs-attached-"));
  for (const n of ["e.png", "a.png", "c.jpg", "b.png", "d.webp"]) writeFileSync(join(dir, n), "x");

  const runWith = async (beats: number, extra: Record<string, unknown> = {}) => {
    const notes: string[] = [];
    const generated: string[] = [];
    let assign: Record<string, string[]> = {};
    const fake = (id: string, sink?: string[]) => ({
      meta: { id },
      params: { parse: (p: unknown) => p },
      async *run(units: Array<{ unitId: string }>, sub: { assign?: Record<string, string[]> }) {
        if (sub.assign !== undefined) assign = sub.assign;
        for (const u of units) { sink?.push(u.unitId); yield { unitId: u.unitId, ok: true, paths: [] }; }
      },
    });
    const ctx = {
      providersFor: () => [fake("local/folder"), fake("mlx/z-image-turbo", generated)],
      paramsFor: () => ({}),
      report: (_unit: string, message: string) => notes.push(message),
      signal: new AbortController().signal,
    };
    const units = Array.from({ length: beats }, (_, i) => ({
      unitId: `image-${String(i).padStart(4, "0")}`, input: { prompt: "a rocket on the pad" },
    }));
    // Lexical, so the test needs no Ollama: ordering by meaning is spread-images' test.
    const params = hybrid.params.parse({ dir, match: "lexical", useAll: true, ...extra });
    const results = [];
    for await (const r of hybrid.run(units as never, params, ctx as never)) results.push(r);
    return { notes, generated, assign, results };
  };

  test("10 beats, 5 images: every image used, none generated, and the log says so", async () => {
    const { notes, generated, assign, results } = await runWith(10);
    expect(results).toHaveLength(10);
    expect(generated).toEqual([]);
    expect(Object.keys(assign)).toHaveLength(10);
    const files = new Set(Object.values(assign).flat().map((p) => p.split("/").at(-1)));
    expect([...files].sort()).toEqual(["a.png", "b.png", "c.jpg", "d.webp", "e.png"]);
    expect(notes).toContain("using your 5 images, generating 0");
  });

  test("3 beats, 5 images: still all five, several to a beat", async () => {
    const { generated, assign } = await runWith(3);
    expect(generated).toEqual([]);
    expect(Object.values(assign).flat()).toHaveLength(5);
  });

  test("asked for more images than attached: only the difference is generated", async () => {
    const { notes, generated } = await runWith(8, { generate: 3 });
    expect(generated).toHaveLength(3);
    expect(notes).toContain("using your 5 images, generating 3");
  });
});

/** ADR 0036: what the router generates is judged by the provider the profile names; photos are not. */
describe("hybrid/photo-or-generate with a judge", () => {
  const runWith = async (judge: { ok: boolean; reason?: string } | undefined) => {
    const notes: string[] = [];
    const judged: string[] = [];
    let released = 0;
    const image = {
      meta: { id: "mlx/flux2-klein" }, params: { parse: (p: unknown) => p },
      async *run(units: Array<{ unitId: string }>) {
        for (const u of units) yield { unitId: u.unitId, ok: true, paths: ["/p.png"], out: { imagePath: "/p.png", width: 1, height: 1 } };
      },
    };
    const vlm = {
      meta: { id: "ollama/qwen3-vl" }, params: { parse: (p: unknown) => p }, isAvailable: async () => judge, unload: async () => { released++; },
      async *run(units: Array<{ unitId: string }>) {
        for (const u of units) { judged.push(u.unitId); yield { unitId: u.unitId, ok: true, paths: [], out: { seen: "x", asked: "x", subject: true, people: false, text: false, problems: [] } }; }
      },
    };
    const ctx = {
      providersFor: (stage: string) => (stage === "judge" ? (judge === undefined ? [] : [vlm]) : [image]),
      paramsFor: () => ({}), report: (_u: string, m: string) => notes.push(m), signal: new AbortController().signal,
      request: { topic: "an eagle learning to fly" },
    };
    const units = [{ unitId: "image-0000", seed: 1, inputHash: "h", input: { prompt: "an eagle", width: 1, height: 1 } }];
    const out = [];
    for await (const r of hybrid.run(units as never, hybrid.params.parse({ generateProvider: "mlx/flux2-klein", judgeProvider: judge === undefined ? "" : "ollama/qwen3-vl" }), ctx as never)) out.push(r);
    return { out, notes, judged, released };
  };

  test("a generated still is judged, and the judge let go", async () => {
    const { out, judged, released } = await runWith({ ok: true });
    expect(judged).toEqual(["image-0000"]);
    expect(released).toBe(1);
    expect(out[0]).toMatchObject({ ok: true, out: { judged: { attempts: 1, problems: [] } } });
  });

  test("a judge that is not installed is said once, and the film goes on without it", async () => {
    const { out, notes, judged } = await runWith({ ok: false, reason: "not pulled" });
    expect(judged).toEqual([]);
    expect(out[0]).toMatchObject({ ok: true });
    expect(notes.filter((n) => n.includes("not pulled"))).toHaveLength(1);
  });

  test("no judge named: as before", async () => {
    expect((await runWith(undefined)).out[0]).toMatchObject({ ok: true, out: { imagePath: "/p.png" } });
  });
});
