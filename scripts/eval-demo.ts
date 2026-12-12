#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CaptureEvents } from "@shared/capture.ts";
import { landed, zoomView } from "@shared/demo-zoom.ts";
import { checkDemo } from "@shared/film-check/demo.ts";
import { locate, textPick, type Pick } from "@shared/locate.ts";
import { modelPick } from "@shared/locate-model.ts";
import { ocrWords } from "@shared/ocr.ts";
import { wordStart, type TimedWord } from "@shared/sync-points.ts";
import { buildDemo } from "@stages/compose/demo.ts";
import type { EvalScore } from "@scripts/eval-record.ts";
import { DEMO, demoCases } from "@scripts/demo-fixtures.ts";

/**
 * The `demo` corpus (plan 07 §3.2, S8), both halves.
 *
 * Geometry (exact, no model; a test in `bun run check`): every captured click of five
 * walkthroughs through the demo fold — is it within 2 % of centre at the zoom's
 * hold, does it land on its word, and is every click that is NOT centred reported by
 * `zoom_off_target`. Narration is timed at 170 words a minute: the fold is under
 * test, not the voice.
 *
 * Locate (sampled; `bun run eval locate`): 25 text-labelled targets and 5 icons on
 * the five apps' first screens. A text target passes when the point is inside its
 * real box (from capture); an icon passes when the answer is a question.
 */
const WPM = 170;
const FPS = 30;

export function timed(narration: string): TimedWord[] {
  const each = Math.round(60_000 / WPM);
  return narration.split(/\s+/u).map((word, i) => ({ word, startMs: 300 + i * each, endMs: 300 + (i + 1) * each - 20 }));
}

export interface Click { app: string; step: number; offX: number; offY: number; within: boolean; flagged: boolean; syncErrMs: number }

export function demoGeometry(scale?: number): { clicks: Click[]; p0: number } {
  const clicks: Click[] = [];
  let p0 = 0;
  for (const w of demoCases().walkthroughs) {
    const ev = CaptureEvents.parse(JSON.parse(readFileSync(join(DEMO, "fixtures", w.app, "walk", "events.json"), "utf8")));
    const words = timed(w.narration);
    const t = buildDemo({
      canvas: { width: ev.width, height: ev.height, fps: FPS }, words,
      narration: { assetId: "nar", durationMs: words.at(-1)?.endMs ?? 0 },
      steps: ev.steps.map((s) => ({ screen: `${w.app}-${s.index}`, point: s.point, cue: s.say ?? s.target })),
      assets: { nar: "nar.wav", ...Object.fromEntries(ev.steps.map((s) => [`${w.app}-${s.index}`, s.screen])) },
      ...(scale === undefined ? {} : { scale }),
    });
    const findings = checkDemo(t);
    p0 += findings.filter((f) => f.level === "P0").length;
    let from = 0;
    for (const [i, shot] of t.segments[0]!.shots.entries()) {
      const at = (id: string) => shot.elements.find((e) => e.kind === "block" && e.blockId === id);
      const zoom = at("focus-zoom");
      const cursor = at("cursor");
      if (zoom?.kind !== "block" || cursor?.kind !== "block") throw new Error(`${w.app} step ${i + 1}: no zoom or cursor`);
      const p = { x: Number(zoom.params["targetX"]), y: Number(zoom.params["targetY"]) };
      const l = landed(p, zoomView(p, Number(zoom.params["scale"])));
      const said = wordStart(words, ev.steps[i]!.say ?? "", from) ?? -1;
      from = said + 1;
      const offX = Math.abs(l.x - 0.5);
      const offY = Math.abs(l.y - 0.5);
      clicks.push({
        app: w.app, step: i + 1, offX, offY, within: Math.max(offX, offY) <= 0.02,
        flagged: findings.some((f) => f.rule === "zoom_off_target" && f.shot === shot.id),
        syncErrMs: Math.abs(shot.startMs + (cursor.sync["click"] ?? 0) - said),
      });
    }
  }
  return { clicks, p0 };
}

const ORACLE = (): Record<string, string | null> => JSON.parse(readFileSync(join(DEMO, "oracle.json"), "utf8")) as Record<string, string | null>;

export async function runLocate(opts: { caller: "model" | "oracle" | "text"; model?: string; log: (l: string) => void }): Promise<EvalScore> {
  const oracle = ORACLE();
  const failures: Array<EvalScore["failures"][number]> = [];
  let passed = 0;
  const cases = demoCases().locate;
  for (const c of cases) {
    const dir = join(DEMO, "fixtures", c.app, "locate");
    const truth = CaptureEvents.parse(JSON.parse(readFileSync(join(dir, "events.json"), "utf8")))
      .steps.find((s) => s.target === c.target)?.box;
    if (truth === undefined) throw new Error(`${c.app}: no captured box for ${c.target}; run scripts/demo-fixtures.ts`);
    const key = `${c.app}: ${c.ask}`;
    const want = oracle[key];
    if (want === undefined) throw new Error(`oracle.json has no answer for "${key}"`);
    const pick: Pick = opts.caller === "model" ? modelPick(opts.model === undefined ? {} : { model: opts.model })
      : opts.caller === "text" ? textPick
      : async (_t, list) => ({ id: oracleId(list, want, truth) });
    const r = await locate(c.ask, await ocrWords(join(dir, "step-01.png")), pick);
    const ok = c.icon === true ? !r.found : r.found && inside(r.point, truth);
    if (ok) passed += 1;
    else failures.push({ case: key, kind: r.found ? "wrong-target" : "refused", detail: r.found ? `picked "${r.text}"` : r.ask });
    opts.log(`${ok ? "ok  " : "MISS"} ${key} → ${r.found ? `"${r.text}"` : "asks"}`);
  }
  const text = cases.filter((c) => c.icon !== true).length;
  const guesses = failures.filter((f) => f.kind === "wrong-target").length;
  opts.log(`text targets ${passed - cases.filter((c) => c.icon === true && !failures.some((f) => f.case === `${c.app}: ${c.ask}`)).length}/${text} · guesses ${guesses}`);
  return { passed, total: cases.length, failures };
}

/** The oracle's answer as an id: the word it names, inside the real box; a question for an icon. */
function oracleId(list: string, want: string | null, box: { x: number; y: number; w: number; h: number }): string | undefined {
  if (want === null) return undefined;
  return [...list.matchAll(/^(\S+) "(.*)" at/gmu)].find((m) => m[2] === want && inside(centre(list, m[1] as string), box))?.[1];
}

const inside = (p: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
function centre(list: string, id: string): { x: number; y: number } {
  const m = new RegExp(`^${id} ".*" at x (\\d+)%, y (\\d+)%$`, "mu").exec(list);
  return { x: Number(m?.[1]) / 100, y: Number(m?.[2]) / 100 };
}

if (import.meta.main) {
  if (process.argv.includes("--text")) {
    const s = await runLocate({ caller: "text", log: (l) => process.stdout.write(`${l}\n`) });
    process.stdout.write(`locate, text baseline: ${s.passed}/${s.total}\n`);
  } else {
    const arg = process.argv.indexOf("--scale");
    const { clicks, p0 } = demoGeometry(arg > 0 ? Number(process.argv[arg + 1]) : undefined);
    for (const c of clicks) process.stdout.write(`${c.within ? "ok  " : "OFF "} ${c.app} ${c.step}  off ${(c.offX * 100).toFixed(1)}%,${(c.offY * 100).toFixed(1)}%  flagged ${c.flagged}  sync ${c.syncErrMs} ms\n`);
    process.stdout.write(`demo geometry: ${clicks.filter((c) => c.within).length}/${clicks.length} within 2 % · P0 ${p0}\n`);
  }
}
