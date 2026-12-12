import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { findChrome } from "@shared/browser-page.ts";
import { CaptureEvents } from "@shared/capture.ts";
import capture from "@tools/capture.ts";

/**
 * A scripted walkthrough of a web app (plan 07 §4.2, [OSS §9]): Playwright does the
 * clicks, and the events file says exactly where each one was — so a click point is
 * measured, never detected afterwards.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;
const out = mkdtempSync(join(tmpdir(), "avs-capture-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

const ctx = { caller: "test", busy: () => false, budget: budgetOf(0) };
const url = `file://${resolve("evals/demo/fixtures/apps/invoices.html")}`;

describe("capture", () => {
  withChrome("each step is a screenshot taken before it acts, and its target's box and centre, as fractions", async () => {
    const r = await runTool(capture, {
      url, out, width: 1280, height: 720,
      steps: [
        { do: "click", target: "New invoice", say: "new" },
        { do: "type", target: "css=#customer", text: "Acme Ltd" },
        { do: "click", target: "Export" },
      ],
    }, ctx);
    if (!r.ok) throw new Error(r.detail);
    const events = CaptureEvents.parse(JSON.parse(readFileSync(join(out, "events.json"), "utf8")));
    expect(events.steps.map((s) => s.label)).toEqual(["New invoice", "", "Export"]);
    for (const s of events.steps) {
      expect(existsSync(join(out, s.screen))).toBe(true);
      expect(s.point.x).toBeCloseTo(s.box.x + s.box.w / 2, 6);
      expect(s.point.y).toBeCloseTo(s.box.y + s.box.h / 2, 6);
      expect(s.box.x).toBeGreaterThanOrEqual(0);
      expect(s.box.x + s.box.w).toBeLessThanOrEqual(1);
    }
    expect(events.steps[0]!.say).toBe("new");
    // The click opened the form, so step 2's screen has the field step 1's did not.
    expect(events.steps[1]!.box.w).toBeGreaterThan(0);
    expect(existsSync(join(out, events.after))).toBe(true);
  }, 60_000);

  withChrome("a target that is not on the page is refused, naming it", async () => {
    const r = await runTool(capture, { url, out, steps: [{ do: "click", target: "Launch rocket" }] }, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toContain("Launch rocket");
  }, 60_000);
});
