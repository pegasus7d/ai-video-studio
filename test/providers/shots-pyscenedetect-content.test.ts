import { describe, expect, test } from "bun:test";
import { cutCtx, cutUnit, hardCutClip } from "../fixtures/hard-cut.ts";
import provider from "@providers/shots/pyscenedetect-content.ts";

describe("pyscenedetect/content", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("shots");
    expect(provider.meta.id).toBe("pyscenedetect/content");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  test("a hard cut at 1 s yields two shots, the cut within one frame", async () => {
    if (!(await provider.isAvailable()).ok) return;
    const results = [];
    for await (const r of provider.run(cutUnit(await hardCutClip()) as never, provider.params.parse({}), cutCtx)) results.push(r);
    const r = results[0]!;
    if (!r.ok) throw new Error(r.error);
    expect(r.out.shots).toHaveLength(2);
    expect(Math.abs(r.out.shots[0]!.endMs - 1000)).toBeLessThanOrEqual(34);
    expect(r.out.shots[1]!.startMs).toBe(r.out.shots[0]!.endMs);
    expect(r.out.shots[1]!.endMs).toBe(2000);
  }, 30_000);
});
