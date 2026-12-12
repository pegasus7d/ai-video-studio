import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldLog, type EditOp } from "@core/edits.ts";
import { hashBytes } from "@core/hash.ts";
import type { Timeline } from "@core/timeline.ts";
import { openComposition } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { checkOp } from "@shared/edit-check.ts";
import { checkPixels } from "@shared/pixel-check/check.ts";
import { withBlocks } from "@shared/overlays.ts";
import { solidPng } from "@shared/png.ts";
import { buildTimeline, type ComposeBeat } from "@stages/compose/build.ts";

/**
 * Corpus `motion` (plan 07 §3.2, slice S5): ten briefs, each answered by a hand-written
 * op (the oracle, E9) that must pass `checkOp`, folded and composed through the real
 * path (`foldLog` → `buildTimeline` → `withBlocks`), then drawn in Chrome:
 *
 * - deterministic: every frame at 0.25 s steps across the block's window, rendered twice, hash-equal;
 * - P0: the pixel audit (`check_film --source pixels`; it samples every overlay's window), findings at P0;
 * - on screen: 0.6 s after the sync word starts (an arrival's length, motion.md), the
 *   brief's key text is visible and wholly inside the canvas.
 *
 * Baseline: the same films with no op — stills and Ken Burns. Not the 7B: b-eval owns Ollama.
 *
 *   bun run scripts/experiments/motion.ts
 */
interface Brief { name: string; sync: string; key: string; op: (atS: number) => EditOp }

const BEATS = [
  "In nineteen twenty four Mallory and Irvine left the last camp",
  "They were seen at eight thousand six hundred metres climbing strongly",
  "Then the cloud closed and nobody saw them alive again",
];
const ov = (block: string, seconds: number, params: Record<string, string | number>) =>
  (at: number): EditOp => ({ op: "overlay", block, at, seconds, params });

export const BRIEFS: ReadonlyArray<Brief> = [
  { name: "opening title", sync: "In", key: "The last climb", op: () => ({ op: "title", shot: "shot-0000", text: "The last climb", as: "title-card" }) },
  { name: "chapter title", sync: "Then", key: "Into the cloud", op: () => ({ op: "title", shot: "shot-0002", text: "Into the cloud", as: "title-card" }) },
  { name: "name a person", sync: "Mallory", key: "George Mallory", op: ov("lower-third", 3, { name: "George Mallory", detail: "Climber, 1886–1924" }) },
  { name: "name a place", sync: "camp", key: "Camp VI", op: ov("lower-third", 3, { name: "Camp VI", detail: "8,170 m", side: "right" }) },
  { name: "one figure", sync: "eight", key: "Last seen", op: ov("stat-counter", 3, { value: 8600, suffix: " m", label: "Last seen" }) },
  { name: "a figure with decimals", sync: "nineteen", key: "Years old", op: ov("stat-counter", 3, { value: 37.5, decimals: 1, label: "Years old" }) },
  { name: "words someone said", sync: "Then", key: "there", op: ov("quote", 4, { text: "Because it's there.", author: "George Mallory" }) },
  { name: "reasons", sync: "cloud", key: "Oxygen", op: ov("list-reveal", 3.5, { heading: "Why they vanished", items: "Oxygen ran out|Cloud closed|A fall" }) },
  { name: "steps", sync: "They", key: "Camp IV", op: ov("list-reveal", 4, { items: "Camp IV|Camp V|Camp VI|The ridge" }) },
  { name: "compare", sync: "climbing", key: "1924", op: ov("bar-chart", 4, { title: "Highest point, m", values: "8170,8320,8600", labels: "1921|1922|1924" }) },
];

const beats = (): ComposeBeat[] => BEATS.map((text, index) => ({
  index, text, audioAsset: `nar-${index}`, audioDurationMs: 3600, imageAsset: "img",
  words: text.split(" ").map((word, i) => ({ word, startMs: i * 300, endMs: i * 300 + 260 })),
}));
const input = { canvas: { width: 640, height: 360, fps: 30 }, beats: beats(), leadInMs: 300, tailMs: 2000,
  assets: { img: "img.png", "nar-0": "n.wav", "nar-1": "n.wav", "nar-2": "n.wav" } };

export function filmFor(b: Brief): { film: Timeline; still: Timeline; syncMs: number; refusal?: string } {
  const still = buildTimeline(input);
  const seg = still.segments[0]!;
  const cue = seg.captions.find((c) => c.text === b.sync);
  if (cue === undefined) throw new Error(`${b.name}: no word "${b.sync}"`);
  const op = b.op(Math.round(cue.startMs / 100) / 10);
  const facts = seg.shots.map((s) => ({ id: s.id, startMs: s.startMs, durationMs: s.durationMs, cues: [] }));
  const refusal = checkOp(op, facts, { canvas: input.canvas });
  const edits = foldLog([op]);
  const film = withBlocks(buildTimeline({ ...input, edits }), edits);
  return { film, still, syncMs: cue.startMs, ...(refusal === undefined ? {} : { refusal: refusal.code }) };
}

const blockWindow = (t: Timeline): { startMs: number; endMs: number } => {
  const e = t.version === 2 ? t.segments[0]?.overlays[0] : undefined;
  return e === undefined ? { startMs: 0, endMs: 0 } : { startMs: e.startMs, endMs: e.startMs + e.durationMs };
};

const KEY_VISIBLE = (key: string) => `(() => {
  const W = innerWidth, H = innerHeight;
  return [...document.querySelectorAll("[data-el] .in *")].some((e) => {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes(${JSON.stringify(key)}))) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= W && r.bottom <= H;
  });
})()`;

async function drawn(page: string, times: number[], key: string, atS: number) {
  const b = await openComposition({ url: `file://${page}`, width: 640, height: 360 });
  try {
    const hashes: string[] = [];
    for (const t of times) { await b.seek(t); hashes.push(hashBytes(await b.png())); }
    await b.seek(atS);
    return { hashes, onScreen: await b.evaluate<boolean>(KEY_VISIBLE(key)) };
  } finally { await b.close(); }
}

export async function score() {
  const rows = [];
  for (const brief of BRIEFS) {
    const dir = mkdtempSync(join(tmpdir(), "motion-"));
    writeFileSync(join(dir, "img.png"), solidPng(64, 36, { r: 28, g: 38, b: 52 }));
    const { film, still, syncMs, refusal } = filmFor(brief);
    const w = blockWindow(film);
    const steps = Array.from({ length: Math.floor((w.endMs - w.startMs) / 250) + 1 }, (_, i) => (w.startMs + i * 250) / 1000);
    const { page } = await stageComposition(join(dir, "c"), film, `file://${dir}`);
    const [a, b] = [await drawn(page, steps, brief.key, syncMs / 1000 + 0.6), await drawn(page, steps, brief.key, syncMs / 1000 + 0.6)];
    // `sampleTimes` samples every overlay's window as well as captions and shots.
    const { findings } = await checkPixels(film, { dir });
    const p0 = findings.filter((f) => f.level === "P0").map((f) => `${f.rule}@${f.atMs}`);
    const gating = findings.filter((f) => f.level !== "info").map((f) => f.rule);
    const stillGating = (await checkPixels(still, { dir })).findings.filter((f) => f.level !== "info").map((f) => f.rule);
    rows.push({ name: brief.name, refusal, frames: a.hashes.length, deterministic: a.hashes.every((h, i) => h === b.hashes[i]),
      differ: steps.filter((_, i) => a.hashes[i] !== b.hashes[i]),
      onScreen: a.onScreen, p0, gating, stillGating });
  }
  return rows;
}

if (import.meta.main) {
  const t0 = performance.now();
  const rows = await score();
  for (const r of rows) {
    console.log(`${r.name.padEnd(24)} refused=${r.refusal ?? "-"} frames=${r.frames} same=${r.deterministic}${r.differ.length > 0 ? `(differ at ${r.differ.join(",")}s)` : ""} onScreen=${r.onScreen} ` +
      `P0=[${r.p0.join(",")}] gating=[${r.gating.join(",")}] still=[${r.stillGating.join(",")}]`);
  }
  console.log(`oracle accepted by checkOp ${rows.filter((r) => r.refusal === undefined).length}/10 · deterministic ${rows.filter((r) => r.deterministic).length}/10 · ` +
    `on screen ${rows.filter((r) => r.onScreen).length}/10 · films with P0 ${rows.filter((r) => r.p0.length > 0).length}/10 · ` +
    `films with any gating finding ${rows.filter((r) => r.gating.length > 0).length}/10 (stills: ${rows.filter((r) => r.stillGating.length > 0).length}/10)`);
  console.log(`wall ${Math.round(performance.now() - t0)} ms`);
}
