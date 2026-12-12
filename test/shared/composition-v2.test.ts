import { describe, expect, test } from "bun:test";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { full, v2Film } from "../fixtures/v2-film.ts";

/**
 * IR v2 as a composition, without a browser: the contract holds for every element kind
 * the browser draws, every transition and every caption style, and model text cannot
 * become markup.
 */
const html = (f = v2Film()) => toCompositionV2(f, { assetBase: "file:///x" });

describe("toCompositionV2", () => {
  for (const transition of ["cut", "crossfade", "dip", "push", "blurSwap"]) {
    for (const style of ["plain", "karaoke", "pop", "blurIn"]) {
      test(`keeps the contract: ${transition} into shot b, ${style} captions`, () => {
        expect(contractProblems(html(v2Film({ transition, style })))).toEqual([]);
      });
    }
  }

  test("every shot, element and caption line is reachable by its IR id", () => {
    const out = html();
    for (const id of ["a", "b"]) expect(out).toContain(`data-shot="${id}"`);
    for (const id of ["a-img", "half", "b-img", "t"]) expect(out).toContain(`data-el="${id}"`);
  });

  test("model text is text: a title cannot inject markup", () => {
    const out = html(v2Film({ title: "<script>alert(1)</script>" }));
    expect(out).not.toContain("<script>alert");
    expect(out).toContain("&lt;script&gt;");
  });

  test("an id cannot break out of its attribute or its selector", () => {
    const out = html(v2Film({ overlays: [{ id: `x" onload="1`, kind: "solid", color: "#000000", startMs: 0, durationMs: 100, z: 1, frame: full }] }));
    expect(out).not.toContain(`" onload="1`);
  });

  test("refuses what it cannot draw yet, by name, instead of drawing a hole", () => {
    const block = { id: "k", kind: "block", blockId: "lowerThird", startMs: 0, durationMs: 1000, z: 1, frame: full };
    expect(() => html(v2Film({ overlays: [block] }))).toThrow(/blocks/u);
  });

  test("a video is an empty <img> the renderer fills frame by frame (S6), never a <video>", () => {
    const video = { id: "v", kind: "video", assetId: "a", startMs: 0, durationMs: 1000, z: 1, frame: full };
    const out = html(v2Film({ overlays: [video] }));
    expect(out).toContain(`<img class="vid fit-cover" alt="" />`);
    expect(out).not.toContain("<video");
  });

  test("a video with a camera move moves like a still: the frame <img> is the Ken Burns target (i2v #8)", () => {
    const kenBurns = { from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 } };
    const video = { id: "v", kind: "video", assetId: "a", startMs: 0, durationMs: 1000, z: 1, frame: full, loop: true, kenBurns };
    const out = html(v2Film({ overlays: [video] }));
    expect(out).toContain(`<img class="vid kb fit-cover" alt="" />`);
    const dom = /id="(e\d+)" data-el="v"/u.exec(out)?.[1];
    expect(out).toContain(`#${dom}i .kb`);
    expect(contractProblems(out)).toEqual([]);
  });
});
