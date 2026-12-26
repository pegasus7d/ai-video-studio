import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/image/series-place.ts";

/** series/place (ADR 0041): a painted shot covers its still, so the still is the set's picture and FLUX draws nothing. */
const dir = mkdtempSync(join(tmpdir(), "place-"));
const run = async (input: object) => {
  const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, "image", `${u}.${ext}`), report: () => {} } as never;
  for await (const r of provider.run([{ unitId: "image-0000", inputHash: "h", seed: 1, input: { prompt: "p", width: 1080, height: 1920, ...input } }] as never, {}, ctx)) return r;
  throw new Error("nothing came back");
};

test("the still is the picture it is handed, at its own size; a shot without one is refused", async () => {
  const still = "series/juno-and-pim/play-park.jpg";
  const r = await run({ still });
  if (!r.ok) throw new Error(r.error);
  expect(readFileSync(r.out.imagePath).equals(readFileSync(still))).toBe(true);
  expect(r.out.width).toBeGreaterThan(100);
  expect(r.out.source).toBeUndefined(); // `source` means a person's photograph, which no clip may cover
  expect(await run({})).toMatchObject({ ok: false });
});
