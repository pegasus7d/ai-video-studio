import { describe, expect, test } from "bun:test";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { sampleTimes } from "@shared/pixel-check/check.ts";
import { full, v2Film } from "../fixtures/v2-film.ts";

/**
 * A block, drawn (ADR 0022): the template's markup filled with escaped text, the
 * block's own style and mount() included once, and one mount call per element that
 * hands it the paused timeline, its host, its params over the manifest's defaults,
 * its window in seconds and its sync points in FILM time.
 */
const block = (over: Record<string, unknown> = {}) => ({
  id: "t1", kind: "block", blockId: "title-card", startMs: 500, durationMs: 3000, z: 5, frame: full,
  params: { title: "Everest, 1924" }, ...over,
});
const html = (overlays: unknown[]) => toCompositionV2(v2Film({ overlays }), { assetBase: "file:///x" });

describe("a block in a composition", () => {
  test("keeps the composition contract", () => {
    expect(contractProblems(html([block()]))).toEqual([]);
  });

  test("its text is filled in, escaped: model text cannot become markup", () => {
    const out = html([block({ params: { title: "<img src=x onerror=1>" } })]);
    expect(out).toContain("&lt;img src=x onerror=1&gt;");
    expect(out).not.toContain("<img src=x");
  });

  test("params cannot close the script they are passed in", () => {
    const out = html([block({ params: { title: "</script><script>alert(1)" } })]);
    expect(out).not.toContain("</script><script>alert");
  });

  test("mounted once per element, with defaults filled and sync points in film time", () => {
    const out = html([block(), block({ id: "t2", startMs: 1000, durationMs: 2000, sync: { in: 200 } })]);
    expect(out.match(/window\.__blocks\["title-card"\] =/gu)?.length).toBe(1);
    const calls = [...out.matchAll(/__blocks\["title-card"\]\(timeline, document\.getElementById\("(\w+)"\), (\{.*?\}), ([\d.]+), ([\d.]+), (\{.*?\})\);/gu)];
    expect(calls.length).toBe(2);
    const [, , params, at, dur, sync] = calls[1] as RegExpMatchArray;
    expect(JSON.parse(params as string)).toMatchObject({ title: "Everest, 1924" });
    expect(Object.keys(JSON.parse(params as string)).length).toBeGreaterThan(1);
    expect([Number(at), Number(dur)]).toEqual([1, 2]);
    expect(JSON.parse(sync as string)).toMatchObject({ in: 1.2 });
  });

  test("an unknown block is refused by name, not drawn as a hole", () => {
    expect(() => html([block({ blockId: "no-such-block" })])).toThrow(/no-such-block/u);
  });
});

describe("the pixel check looks at blocks", () => {
  test("an overlay's window is sampled at a quarter, half and three quarters, captions or not", () => {
    const film = v2Film({ overlays: [block({ startMs: 2200, durationMs: 1200 })] });
    expect(sampleTimes(film)).toEqual(expect.arrayContaining([2500, 2800, 3100]));
  });
});
