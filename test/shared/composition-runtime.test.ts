import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { RUNTIME_SCRIPTS, stageComposition, vendorRuntime } from "@shared/composition/stage.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { v2Film } from "../fixtures/v2-film.ts";

/**
 * The page's timeline (ADR 0027): anime.js under a three-verb wrapper in seconds. A
 * frame must be a function of the seeked time alone, whichever way the renderer
 * arrived there — so a value `set` at 1 s is gone again when seeking back to 0.5 s.
 * anime.js alone keeps the first `set` of a property after a backward seek (probed);
 * the wrapper pins the value it replaces.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

const page = (script: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "avs-runtime-"));
  vendorRuntime(dir);
  const file = join(dir, "index.html");
  writeFileSync(file, `<!doctype html><html><head>${RUNTIME_SCRIPTS}<style>#c{visibility:hidden}</style></head><body>
<div id="c">start</div><div id="f">f</div><script>
window.__timelines = window.__timelines || {};
const timeline = window.__timeline();
${script}
window.__timelines.main = timeline;</script></body></html>`);
  return file;
};

describe("the page timeline", () => {
  withChrome("a set is undone by seeking back before it", async () => {
    const p = await openComposition({ url: `file://${page(`
      timeline.set("#c", { visibility: "visible", textContent: "one" }, 1);
      timeline.set("#c", { textContent: "two" }, 2);`)}`, width: 100, height: 100 });
    try {
      for (const [t, vis, text] of [[2.5, "visible", "two"], [1.5, "visible", "one"], [0.5, "hidden", "start"], [2.5, "visible", "two"]] as const) {
        await p.seek(t);
        expect(await p.style("#c", "visibility")).toBe(vis);
        expect(await p.evaluate<string>(`document.querySelector("#c").textContent`)).toBe(text);
      }
    } finally { await p.close(); }
  }, 30_000);

  withChrome("a fromTo shows its from-values before it starts, and tweens in seconds", async () => {
    const p = await openComposition({ url: `file://${page(`
      timeline.fromTo("#f", { opacity: 0 }, { opacity: 1, duration: 1, ease: "linear" }, 1);
      timeline.to("#f", { opacity: 0, duration: 0.5, ease: "linear" }, 3);`)}`, width: 100, height: 100 });
    try {
      const at = async (t: number) => { await p.seek(t); return Number(await p.style("#f", "opacity")); };
      expect(await at(3.25)).toBeCloseTo(0.5, 2);
      expect(await at(0.5)).toBe(0);
      expect(await at(1.5)).toBeCloseTo(0.5, 2);
      expect(await at(2)).toBe(1);
      expect(await at(4)).toBe(0);
    } finally { await p.close(); }
  }, 30_000);

  test("a staged page carries anime.js and the wrapper, and no GSAP", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-runtime-stage-"));
    const { html } = await stageComposition(dir, v2Film({ transition: "crossfade" }), `file://${dir}`);
    expect(html).toContain(RUNTIME_SCRIPTS);
    expect(html).not.toMatch(/gsap/iu);
    expect(existsSync(join(dir, "vendor", "anime.umd.min.js"))).toBe(true);
    expect(readFileSync(join(dir, "vendor", "timeline.js"), "utf8")).toContain("createTimeline");
    expect(contractProblems(html)).toEqual([]);
  });

  test("a page that drives anime.js itself is refused: only the wrapper's timeline is paused and pinned", () => {
    const ok = readFileSync(page(""), "utf8");
    expect(contractProblems(ok)).toEqual([]);
    expect(contractProblems(ok.replace("window.__timeline();", "anime.createTimeline();")).join(" ")).toMatch(/anime\.js directly/u);
  });
});
