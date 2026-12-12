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
      meta: { id: "mlx/flux2-klein" },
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
