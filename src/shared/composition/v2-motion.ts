import type { Canvas } from "@core/timeline.ts";
import type { CaptionTrack, Element, Transition, Tween } from "@core/timeline-elements.ts";
import { pillTweens, type CaptionLine } from "@shared/composition/caption-lines.ts";
import { tweenableTransform } from "@shared/composition/transform.ts";
import { characterTweens } from "@shared/composition/v2-character.ts";

/**
 * What IR v2 does over time, as tweens on the paused timeline (ADR 0018) — the half
 * of the v2 composition that is not markup, split from v2.ts on the same seam as
 * motion.ts is from composition.ts.
 *
 * Every value is set by the timeline at a time, never by CSS animation, so a seek
 * fully determines the frame.
 */
export interface ShotPlan {
  readonly dom: string;
  readonly startMs: number;
  /** Includes the hold under the next shot's transition. */
  readonly endMs: number;
  readonly into: Transition;
}
export interface Placed {
  readonly dom: string;
  readonly element: Element;
  /** Film time. */
  readonly startMs: number;
  readonly endMs: number;
}

const secs = (ms: number): string => String(Math.round(ms) / 1000);
const at = (target: string, vars: string, ms: number) => `
      timeline.set("${target}", ${vars}, ${secs(ms)});`;
const fromTo = (target: string, from: string, to: string, ms: number) => `
      timeline.fromTo("${target}", ${from}, ${to}, ${secs(ms)});`;

/** A shot shows from its start to its end; a transition is how the next one arrives over it. */
export function shotTweens(shots: ReadonlyArray<ShotPlan>): string {
  return shots.map((s, i) => {
    const body = `#${s.dom}b`;
    let out = at(body, `{ visibility: "visible" }`, s.startMs) + at(body, `{ visibility: "hidden" }`, s.endMs);
    const prev = shots[i - 1];
    if (prev === undefined || s.into.kind === "cut") return out;
    const d = s.into.durationMs;
    const was = `#${prev.dom}b`;
    switch (s.into.kind) {
      case "crossfade":
        out += fromTo(body, `{ opacity: 0 }`, `{ opacity: 1, duration: ${secs(d)}, ease: "linear" }`, s.startMs);
        break;
      case "dip":
        out += `
      timeline.to("${was}", { opacity: 0, duration: ${secs(d / 2)}, ease: "inCubic" }, ${secs(s.startMs)});`;
        out += fromTo(body, `{ opacity: 0 }`, `{ opacity: 1, duration: ${secs(d / 2)}, ease: "outCubic" }`, s.startMs + d / 2);
        break;
      case "push":
        out += fromTo(body, `{ x: "100%" }`, `{ x: "0%", duration: ${secs(d)}, ease: "inOutCubic" }`, s.startMs);
        out += fromTo(was, `{ x: "0%" }`, `{ x: "-100%", duration: ${secs(d)}, ease: "inOutCubic" }`, s.startMs);
        break;
      case "blurSwap":
        out += fromTo(body, `{ opacity: 0, filter: "blur(8px)" }`, `{ opacity: 1, filter: "blur(0px)", duration: ${secs(d)}, ease: "outQuart" }`, s.startMs);
        out += fromTo(was, `{ filter: "blur(0px)" }`, `{ filter: "blur(8px)", duration: ${secs(d)}, ease: "inCubic" }`, s.startMs);
        break;
    }
    return out;
  }).join("");
}

/** A tween's value in the page timeline's vocabulary; x and y are fractions of the canvas, like a frame. */
function vars(t: Tween, v: number, canvas: Canvas): string {
  switch (t.property) {
    case "x": return `x: ${v * canvas.width}`;
    case "y": return `y: ${v * canvas.height}`;
    case "blur": return `filter: "blur(${v}px)"`;
    default: return `${t.property}: ${v}`;
  }
}

/**
 * The IR's ease names (kept: they are stored in films and written by packs) as anime.js's.
 * powerN is a polynomial of degree N + 1: power2 is cubic.
 */
export const EASE: Record<Tween["ease"], string> = {
  "none": "linear", "power2.out": "outCubic", "power4.out": "outQuint", "expo.out": "outExpo",
  "power2.inOut": "inOutCubic", "power3.in": "inQuart", "back.out": "outBack",
};

export function elementTweens(placed: ReadonlyArray<Placed>, canvas: Canvas): string {
  return placed.map(({ dom, element: e, startMs, endMs }) => {
    const inner = `#${dom}i`;
    let out = at(`#${dom}`, `{ visibility: "visible" }`, startMs) + at(`#${dom}`, `{ visibility: "hidden" }`, endMs);
    if (e.kind === "image" && e.kenBurns !== undefined) {
      out += fromTo(`${inner} .kb`, `{ transform: "${tweenableTransform(e.kenBurns.from)}" }`,
        `{ transform: "${tweenableTransform(e.kenBurns.to)}", duration: ${secs(e.durationMs)}, ease: "inOutCubic" }`, startMs);
    }
    if (e.kind === "image" && e.parallax !== undefined) {
      // Linear, so the sweep across an overlong shot's moves has no seam; the far layer goes a quarter as far.
      const px = (v: number) => String(Math.round(v * canvas.width * e.frame.w * 100) / 100);
      const { from, to } = e.parallax;
      for (const [cls, k] of [["f", 1], ["b", 0.25]] as const) {
        out += fromTo(`${inner} .px.${cls}`, `{ x: ${px(from * k)} }`, `{ x: ${px(to * k)}, duration: ${secs(e.durationMs)}, ease: "linear" }`, startMs);
      }
    }
    for (const t of e.motion) {
      out += fromTo(inner, `{ ${vars(t, t.from, canvas)} }`,
        `{ ${vars(t, t.to, canvas)}, duration: ${secs(t.durationMs)}, ease: "${EASE[t.ease]}" }`, startMs + t.startMs);
    }
    if (e.kind === "text") {
      // Entrances ease OUT: ease-in delays the moment a viewer is watching (motion.ts).
      if (e.entrance === "fade") out += fromTo(inner, `{ opacity: 0 }`, `{ opacity: 1, duration: 0.3, ease: "outCubic" }`, startMs);
      if (e.entrance === "blurIn") {
        out += fromTo(inner, `{ opacity: 0, filter: "blur(8px)" }`, `{ opacity: 1, filter: "blur(0px)", duration: 0.4, ease: "outQuart" }`, startMs);
      }
      if (e.exit === "fade") out += `
      timeline.to("${inner}", { opacity: 0, duration: 0.3, ease: "inCubic" }, ${secs(Math.max(startMs, endMs - 300))});`;
    }
    return out;
  }).join("") + characterTweens(placed);
}

/** One caption line per group of words; the style decides how it arrives and what is lit. */
export function captionTweens(lines: ReadonlyArray<CaptionLine>, style: CaptionTrack["style"], highlight = "#7c3aed"): string {
  return (style === "pill" ? pillTweens(lines, highlight) : "") + lines.map((line, i) => {
    const span = `#cue-${i} span`;
    let out = style === "blurIn"
      ? at(span, `{ visibility: "visible" }`, line.startMs) +
        fromTo(span, `{ opacity: 0, filter: "blur(8px)" }`, `{ opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "outQuart" }`, line.startMs)
      : at(span, `{ opacity: 1, visibility: "visible" }`, line.startMs);
    for (const [j, w] of line.words.entries()) {
      const word = `#cue-${i}-w${j}`;
      if (style === "karaoke") out += at(word, `{ color: "#ffffff" }`, w.startMs) + at(word, `{ color: "rgba(255,255,255,0.55)" }`, w.endMs);
      if (style === "pop") out += fromTo(word, `{ opacity: 0, scale: 0.6 }`, `{ opacity: 1, scale: 1, duration: 0.12, ease: "outBack" }`, w.startMs);
    }
    return out + at(span, `{ opacity: 0, visibility: "hidden" }`, line.endMs);
  }).join("");
}
