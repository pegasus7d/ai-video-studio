import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV2 } from "@core/timeline.ts";
import { blockRenderProblems, demoFilm } from "@scripts/blocks-render.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";

/**
 * The branded look's blocks (report youtube-look §1.3): deterministic forwards, the same
 * reached backwards, above the captions — the block gate — and drawn from the kit.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;
const NEW = ["table-card", "pill-tag", "brand-plate"];

async function textAt(id: string, params: Record<string, string | number>, at: number, js: string): Promise<string> {
  const film = demoFilm(id);
  const seg = film.segments[0];
  const withParams = TimelineV2.parse({ ...film, segments: [{ ...seg, overlays: seg?.overlays.map((o) => ({ ...o, params })) }] });
  const dir = mkdtempSync(join(tmpdir(), `look-${id}-`));
  const { page } = await stageComposition(dir, withParams, `file://${dir}`);
  const b = await openComposition({ url: `file://${page}`, width: 640, height: 360 });
  try { await b.seek(at); return await b.evaluate<string>(js); } finally { await b.close(); }
}

describe("the look's blocks", () => {
  withChrome("pass the block gate: deterministic, seek-order free, drawn, above the captions", async () => {
    expect(await blockRenderProblems(NEW)).toEqual([]);
  }, 180_000);

  withChrome("brand-plate with no label says the kit's channel name", async () => {
    expect(await textAt("brand-plate", {}, 1, `document.querySelector(".bp-plate").textContent`)).toBe("Your Channel");
  }, 30_000);

  withChrome("table-card draws given cells, one mark per row, on the kit's paper", async () => {
    const got = await textAt("table-card", { columns: "Step|Who|Done", cells: "Plan|Ana|x;Build|Raj|x" }, 2,
      `JSON.stringify([[...document.querySelectorAll(".tbc-cell")].map((e) => e.textContent),
        document.querySelectorAll(".tbc-mark").length, getComputedStyle(document.querySelector(".tbc-card")).backgroundColor])`);
    expect(JSON.parse(got)).toEqual([["Plan", "Ana", "Build", "Raj"], 2, "rgb(255, 255, 255)"]);
  }, 30_000);

  withChrome("pill-tag takes the kit's highlight when asked, its accent otherwise", async () => {
    const bg = `getComputedStyle(document.querySelector(".pt-pill")).backgroundColor`;
    expect(await textAt("pill-tag", { tone: "highlight" }, 1, bg)).toBe("rgb(255, 255, 255)");
    expect(await textAt("pill-tag", {}, 1, bg)).toBe("rgb(16, 185, 129)");
  }, 30_000);
});
