#!/usr/bin/env bun
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { captureWalkthrough, type CaptureStep } from "@shared/capture.ts";

/**
 * Re-captures the `demo` corpus's screenshots and events from its fixture apps
 * (`evals/demo/fixtures/apps/*.html`) with the `capture` code itself — so the click
 * points the corpus is scored on are the ones capture measures, not hand-typed.
 *
 *   evals/demo/fixtures/<app>/walk/    one screenshot a step, events.json
 *   evals/demo/fixtures/<app>/locate/  step-01.png (the app's first screen) and
 *                                      events.json: every locate target's box, by hover
 *
 * Run after editing an app or cases.json: `bun run scripts/demo-fixtures.ts`.
 */
export const DEMO = "evals/demo";

export interface DemoCases {
  readonly walkthroughs: ReadonlyArray<{ app: string; narration: string; steps: CaptureStep[] }>;
  readonly locate: ReadonlyArray<{ app: string; ask: string; target: string; icon?: boolean }>;
}
export const demoCases = (): DemoCases => JSON.parse(readFileSync(join(DEMO, "cases.json"), "utf8")) as DemoCases;
export const appUrl = (app: string): string => `file://${resolve(DEMO, "fixtures", "apps", `${app}.html`)}`;

if (import.meta.main) {
  const cases = demoCases();
  for (const w of cases.walkthroughs) {
    const out = join(DEMO, "fixtures", w.app, "walk");
    rmSync(out, { recursive: true, force: true });
    await captureWalkthrough({ url: appUrl(w.app), steps: w.steps, out });
  }
  for (const app of [...new Set(cases.locate.map((c) => c.app))]) {
    const out = join(DEMO, "fixtures", app, "locate");
    rmSync(out, { recursive: true, force: true });
    const steps = cases.locate.filter((c) => c.app === app).map((c) => ({ do: "hover" as const, target: c.target }));
    await captureWalkthrough({ url: appUrl(app), steps, out });
    // Hovering draws nothing in these apps, so every step's screen is the first one.
    for (const f of readdirSync(out)) if (/^(step-(?!01)\d+|after)\.png$/u.test(f)) rmSync(join(out, f));
  }
  process.stdout.write("demo fixtures captured\n");
}
