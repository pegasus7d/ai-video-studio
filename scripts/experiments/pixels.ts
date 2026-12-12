import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTimeline, type Timeline } from "@core/timeline.ts";
import type { FilmRule } from "@shared/film-check/rules.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { checkPixels } from "@shared/pixel-check/check.ts";
import { solidPng } from "@shared/png.ts";

/**
 * Corpus `pixels` (plan 07 §3.2, slice S3): 20 compositions with one seeded fault
 * (four each of clipped caption, text off frame, overlap, low contrast, blank span)
 * and 10 clean. A fault is caught when its rule is reported above `info`; a false
 * alarm is any finding above `info` on a clean film. Seeds that the timeline restyles inline
 * (word colour, image opacity) need `!important`, or the fault is never drawn. Baseline: today's Timeline
 * check on the same films, which never opens the page.
 *
 *   bun run scripts/experiments/pixels.ts
 */
interface Case {
  readonly name: string;
  readonly want?: FilmRule;
  readonly css?: string;
  /** HTML placed first inside #root. */
  readonly html?: string;
  readonly words?: [string, string];
  /** Image behind both shots: dark by default. */
  readonly image?: "dark" | "bright" | "mid" | "missing";
  /** Captions only over the first shot, so a blank second shot has nothing drawn. */
  readonly firstOnly?: boolean;
}

const title = (style: string): string =>
  `<div style="position:absolute;z-index:9;color:#fff;font:700 24px sans-serif;${style}">CHAPTER ONE</div>`;

export const CASES: ReadonlyArray<Case> = [
  { name: "clip-wide-box", want: "text_clipped", css: "#cue-0 span{flex:none;width:680px;max-width:none}" },
  { name: "clip-long-word", want: "text_clipped", css: ".cue span{font-size:40px}",
    words: ["Pneumonoultramicroscopicsilicovolcanoconiosis", "ok"] },
  { name: "clip-nowrap", want: "text_clipped", css: ".cue span{white-space:nowrap;max-width:none;font-size:44px}" },
  { name: "clip-shifted", want: "text_clipped", css: ".cue span{position:relative;left:300px}" },
  { name: "off-below", want: "text_off_frame", css: ".cue{transform:translateY(400px)}" },
  { name: "off-left", want: "text_off_frame", css: ".cue{transform:translateX(-700px)}" },
  { name: "off-top", want: "text_off_frame", css: ".cue span{position:relative;top:-420px}" },
  { name: "off-right", want: "text_off_frame", css: ".cue span{margin-left:2000px}" },
  { name: "overlap-centre", want: "text_overlap", html: title("left:240px;top:300px") },
  { name: "overlap-left", want: "text_overlap", html: title("left:160px;top:290px") },
  { name: "overlap-big", want: "text_overlap", html: title("left:0;top:250px;font-size:60px") },
  { name: "overlap-right", want: "text_overlap", html: title("left:330px;top:305px") },
  { name: "contrast-bright-image", want: "low_contrast", image: "bright" },
  { name: "contrast-faint-words", want: "low_contrast", css: ".cue b{color:rgba(255,255,255,.12)!important}" },
  { name: "contrast-dark-on-dark", want: "low_contrast", css: ".cue b{color:#2a2f38!important}" },
  { name: "contrast-mid-image", want: "low_contrast", image: "mid" },
  { name: "blank-missing-image", want: "blank_span", image: "missing", firstOnly: true },
  { name: "blank-hidden-shot", want: "blank_span", css: "#shot-0001 img{display:none}", firstOnly: true },
  { name: "blank-transparent", want: "blank_span", css: "#shot-0001 img{opacity:0!important}", firstOnly: true },
  { name: "blank-all-hidden", want: "blank_span", css: ".clip .pic{visibility:hidden!important}", firstOnly: true },
  { name: "clean-default" },
  { name: "clean-short-words", words: ["yes", "no"] },
  { name: "clean-two-lines", words: ["the lighthouse keeper walked", "out into the storm at night"] },
  { name: "clean-title-top", html: title("left:20px;top:20px") },
  { name: "clean-title-right", html: title("right:20px;top:20px") },
  { name: "clean-first-only", firstOnly: true },
  { name: "clean-yellow-words", css: ".cue b{color:#ffd84a}" },
  { name: "clean-bigger-type", css: ".cue span{font-size:28px}" },
  { name: "clean-numbers", words: ["in 1924 they climbed", "to 8,600 metres"] },
  { name: "clean-punctuation", words: ["'Because it's there.'", "— George Mallory"] },
];

const COLOURS = { dark: { r: 20, g: 30, b: 40 }, bright: { r: 235, g: 235, b: 235 }, mid: { r: 128, g: 128, b: 128 } };

export function timelineOf(c: Case): Timeline {
  const [a, b] = c.words ?? ["the keeper lit the lamp", "and waited for the ships"];
  const cue = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });
  const shot = (id: string, startMs: number) => ({ id, assetId: id === "shot-0000" || c.image !== "missing" ? "img" : "gone",
    startMs, durationMs: 2000, from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 } });
  return parseTimeline({
    version: 1, canvas: { width: 640, height: 360, fps: 30 }, assets: { img: "img.png", gone: "gone.png" },
    segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 4000,
      shots: [shot("shot-0000", 0), shot("shot-0001", 2000)],
      // One cue per line: a cue's whole text is one caption line here, so the fault is on the line.
      captions: c.firstOnly === true ? [cue(a, 100, 1900)] : [cue(a, 100, 1900), cue(b, 2100, 3900)] }],
    audio: [],
  });
}

export interface Row { name: string; want?: FilmRule; caught: boolean; gating: string[]; baseline: string[] }

export async function score(): Promise<Row[]> {
  const rows: Row[] = [];
  for (const c of CASES) {
    const dir = mkdtempSync(join(tmpdir(), "pixels-"));
    writeFileSync(join(dir, "img.png"), solidPng(64, 36,
      COLOURS[c.image === "bright" || c.image === "mid" ? c.image : "dark"]));
    const t = timelineOf(c);
    const { findings } = await checkPixels(t, { dir, patch: (h) => h
      .replace("</style>", `${c.css ?? ""}</style>`)
      .replace(/(<div id="root"[^>]*>)/u, `$1${c.html ?? ""}`) });
    const gating = findings.filter((f) => f.level !== "info").map((f) => f.rule);
    rows.push({ name: c.name, ...(c.want === undefined ? {} : { want: c.want }),
      caught: c.want !== undefined && gating.includes(c.want), gating,
      baseline: checkTimeline(t).filter((f) => f.level !== "info").map((f) => f.rule) });
  }
  return rows;
}

if (import.meta.main) {
  const t0 = performance.now();
  const rows = await score();
  for (const r of rows) {
    console.log(`${r.name.padEnd(22)} want=${(r.want ?? "-").padEnd(15)} caught=${r.caught} pixels=[${r.gating.join(",")}] timeline=[${r.baseline.join(",")}]`);
  }
  const faulty = rows.filter((r) => r.want !== undefined);
  const clean = rows.filter((r) => r.want === undefined);
  console.log(`pixels:   caught ${faulty.filter((r) => r.caught).length}/20, false ${clean.filter((r) => r.gating.length > 0).length}/10`);
  console.log(`timeline: caught ${faulty.filter((r) => r.baseline.includes(r.want!)).length}/20, flags on clean ${clean.filter((r) => r.baseline.length > 0).length}/10`);
  console.log(`wall ${Math.round(performance.now() - t0)} ms`);
}
