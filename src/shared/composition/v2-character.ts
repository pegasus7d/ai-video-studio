import type { Element } from "@core/timeline-elements.ts";
import { loadRig, type LottieRig, type SvgRig } from "@shared/character/rig.ts";

/**
 * A character element as markup and as tweens (plan 07 §4.3).
 *
 * An SVG rig is inline SVG whose parts are `data-part`s (not ids: two characters may
 * share a rig). Poses, gestures and the mouth become `fromTo`s and `set`s on the same
 * paused timeline as everything else, with explicit from-values, so a seek decides
 * every angle whichever way the renderer arrived at that time.
 *
 * A Lottie rig is a canvas drawn by dotlottie-web (MIT, vendored by `stage.ts`) through
 * a seek adapter: the timeline's `seek` is wrapped to set each player's frame from the
 * time alone, and the player's load is pushed onto `window.__loading`, which the page
 * opener awaits before the first frame.
 */
type Character = Extract<Element, { kind: "character" }>;

const POSE_MS = 300;
const RETURN_MS = 250;
const secs = (ms: number): string => String(Math.round(ms) / 1000);
const json = (v: unknown): string => JSON.stringify(v).replace(/</gu, "\\u003c");

export function characterMarkup(e: Character): string {
  const rig = loadRig(e.characterId);
  if (rig.kind === "portrait") {
    throw new Error(`character ${e.characterId} is a portrait: it is drawn from its mlx/liveportrait clips, never as a rig (ADR 0026)`);
  }
  if (rig.kind === "lottie") {
    if (e.poses.length + e.gestures.length + e.mouth.length > 0) {
      throw new Error(`character ${e.characterId} is a Lottie: its acting is baked in, so it takes no poses, gestures or mouth`);
    }
    return `<canvas class="lottie" style="position:absolute;inset:0;width:100%;height:100%"></canvas>`;
  }
  for (const p of e.poses) if (rig.poses[p.name] === undefined) throw new Error(`character ${e.characterId} has no pose "${p.name}"`);
  return `<svg class="rig" viewBox="${rig.viewBox}" preserveAspectRatio="xMidYMax meet" style="position:absolute;inset:0;width:100%;height:100%">${rig.markup.replace(/\bid="/gu, 'data-part="')}</svg>`;
}

/** Tweens for every character among the placed elements; empty when there are none. */
export function characterTweens(placed: ReadonlyArray<{ dom: string; element: Element; startMs: number }>): string {
  let out = "";
  let lotties = 0;
  for (const { dom, element: e, startMs } of placed) {
    if (e.kind !== "character") continue;
    const rig = loadRig(e.characterId);
    if (rig.kind === "svg") out += rigTweens(dom, e, rig, startMs);
    else if (rig.kind === "lottie") { out += lottieTweens(dom, rig, startMs, lotties === 0); lotties++; }
  }
  return out;
}

function rigTweens(dom: string, e: Character, rig: SvgRig, startMs: number): string {
  const sel = (part: string) => json(`#${dom} [data-part="${part}"]`);
  const origin = (part: string) => json(rig.parts[part]!.pivot.map((v) => `${v}px`).join(" "));
  const angle: Record<string, number> = Object.fromEntries(Object.keys(rig.parts).map((p) => [p, rig.poses["idle"]![p] ?? 0]));
  const poseAngles = (name: string) => Object.fromEntries(Object.keys(rig.parts).map((p) => [p, rig.poses[name]?.[p] ?? 0]));
  // Each part turns about its pivot in the rig's own units: the view box is the reference box.
  let out = Object.keys(rig.parts).map((p) => `
      timeline.set(${sel(p)}, { transformBox: "view-box", transformOrigin: ${origin(p)}, rotate: ${angle[p]} }, 0);`).join("");
  const turn = (part: string, to: number, atMs: number, durationMs: number) => {
    out += `
      timeline.fromTo(${sel(part)}, { rotate: ${angle[part]} }, { rotate: ${to}, duration: ${secs(durationMs)}, ease: "inOutCubic" }, ${secs(atMs)});`;
    angle[part] = to;
  };

  // Poses and gestures in time order, from one running set of angles, so every tween's
  // from-value is where the last one left that part.
  let pose = poseAngles("idle");
  const events = [...e.poses.map((p) => ({ ...p, pose: true })), ...e.gestures.map((g) => ({ ...g, pose: false }))]
    .sort((a, b) => a.atMs - b.atMs || Number(b.pose) - Number(a.pose));
  for (const ev of events) {
    const t0 = startMs + ev.atMs;
    if (ev.pose) {
      pose = poseAngles(ev.name);
      for (const [p, a] of Object.entries(pose)) if (a !== angle[p]) turn(p, a, t0, POSE_MS);
      continue;
    }
    const keys = rig.gestures[ev.name]!;
    let prev = 0;
    for (const [t, angles] of keys) {
      for (const [p, a] of Object.entries(angles)) turn(p, a, t0 + prev + rig.parts[p]!.lag, t - prev);
      prev = t;
    }
    for (const [p, a] of Object.entries(pose)) if (a !== angle[p]) turn(p, a, t0 + prev + rig.parts[p]!.lag, RETURN_MS);
  }

  // The mouth: one shape shown at a time, switched at each change point.
  const shapes = rig.mouth.map(sel);
  out += `
      timeline.set([${shapes.join(", ")}], { opacity: 0 }, 0);
      timeline.set(${shapes[0]}, { opacity: 1 }, 0);`;
  let shown = 0;
  for (const [ms, level] of e.mouth) {
    if (level === shown) continue;
    out += `
      timeline.set(${shapes[shown]}, { opacity: 0 }, ${secs(startMs + ms)}); timeline.set(${shapes[level]}, { opacity: 1 }, ${secs(startMs + ms)});`;
    shown = level;
  }
  return out;
}

function lottieTweens(dom: string, rig: LottieRig, startMs: number, first: boolean): string {
  const wrap = first ? `
      window.__onSeek = [];
      { const seek = timeline.seek.bind(timeline);
        timeline.seek = (t, s) => { const r = seek(t, s); for (const f of window.__onSeek) f(timeline.time()); return r; }; }` : "";
  return `${wrap}
      (window.__loading = window.__loading || []).push(import("./vendor/dotlottie/index.js").then(async ({ DotLottie }) => {
        DotLottie.setWasmUrl(new URL("./vendor/dotlottie/dotlottie-player.wasm", location.href).href);
        const canvas = document.querySelector(${json(`#${dom} canvas`)});
        const box = canvas.getBoundingClientRect();
        canvas.width = Math.round(box.width * devicePixelRatio); canvas.height = Math.round(box.height * devicePixelRatio);
        const player = new DotLottie({ canvas, data: ${json(rig.data)}, autoplay: false, loop: false,
          renderConfig: { autoResize: false, freezeOnOffscreen: false } });
        await new Promise((ok, no) => { player.addEventListener("load", ok); player.addEventListener("loadError", no); });
        const draw = (t) => { const s = Math.max(0, t - ${secs(startMs)});
          player.setFrame(${rig.ip} + ((s * ${rig.fr}) % ${rig.op - rig.ip})); };
        window.__onSeek.push(draw); draw(timeline.time());
      }));`;
}
