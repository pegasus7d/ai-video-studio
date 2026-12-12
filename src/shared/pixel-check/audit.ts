import type { CompositionPage } from "@shared/browser-page.ts";
import type { Rgb } from "@shared/png.ts";
import type { Box, PixelSample, TextUnit } from "@shared/pixel-check/findings.ts";

/**
 * The measuring half of the pixel check, run inside the page the renderer opens.
 *
 * Written against `CompositionPage`, not ported: HyperFrames' `*.browser.js` audits
 * assume their runtime, and the rules are small (plan 07 §4.0). The script is a
 * string because Bun-side code has no DOM types (see `browser-page.ts`).
 *
 * A text unit is a non-inline element holding text directly or through inline
 * children — a caption line's `<span>`, not each lit `<b>` word in it.
 */
const MEASURE = `(() => {
  const root = document.getElementById("root") || document.body;
  const R = root.getBoundingClientRect();
  const rel = (l, t, r, b) => ({ x: Math.round(l - R.left), y: Math.round(t - R.top),
    width: Math.round(r - l), height: Math.round(b - t) });
  const shown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const inline = (n) => n.nodeType === 1 && getComputedStyle(n).display === "inline";
  const hasText = (n) => (n.nodeType === 3 || inline(n)) && n.textContent.trim() !== "";
  for (const old of root.querySelectorAll("[data-avs-unit]")) old.removeAttribute("data-avs-unit");
  const units = [];
  let i = 0;
  for (const el of root.querySelectorAll("*")) {
    const cs = getComputedStyle(el);
    if (cs.display === "inline" || cs.display === "none") continue;
    if (![...el.childNodes].some(hasText) || !shown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const g = range.getBoundingClientRect(), b = el.getBoundingClientRect();
    let c = { l: R.left, t: R.top, r: R.right, b: R.bottom };
    for (let p = el.parentElement; p !== null && p !== root.parentElement; p = p.parentElement) {
      if (getComputedStyle(p).overflow === "visible") continue;
      const q = p.getBoundingClientRect();
      c = { l: Math.max(c.l, q.left), t: Math.max(c.t, q.top), r: Math.min(c.r, q.right), b: Math.min(c.b, q.bottom) };
    }
    const inks = [...el.childNodes].filter(hasText).map((n) => getComputedStyle(n.nodeType === 1 ? n : el));
    const colours = [...new Set(inks.map((s) => s.color))];
    const strokes = [...new Set(inks.map((s) => s.webkitTextStrokeColor + "|" + parseFloat(s.webkitTextStrokeWidth)))];
    const [ring, ringPx] = strokes.length === 1 ? strokes[0].split("|") : ["", "0"];
    el.setAttribute("data-avs-unit", String(i++));
    units.push({
      id: el.id || ((el.parentElement && el.parentElement.id) || "?") + " " + el.tagName.toLowerCase(),
      text: el.textContent.trim().replace(/\\s+/g, " "),
      box: rel(Math.min(b.left, g.left), Math.min(b.top, g.top), Math.max(b.right, g.right), Math.max(b.bottom, g.bottom)),
      clip: rel(c.l, c.t, Math.max(c.l, c.r), Math.max(c.t, c.b)),
      fontPx: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 600,
      colors: colours,
      ...(Number(ringPx) > 0 ? { outline: { color: ring, px: Number(ringPx) } } : {}),
    });
  }
  const pictured = [...root.querySelectorAll("img,video,canvas,svg")].some((e) => {
    if (!shown(e) || (e.tagName === "IMG" && !(e.complete && e.naturalWidth > 0))) return false;
    const q = e.getBoundingClientRect();
    return q.right > R.left && q.left < R.right && q.bottom > R.top && q.top < R.bottom;
  });
  return { drawn: pictured || units.length > 0, units };
})()`;

/** Hide one unit, then put back exactly the inline visibility the timeline had set on it. */
const hide = (i: number, on: boolean): string => `(() => {
  const el = document.querySelector('[data-avs-unit="${i}"]');
  if (el === null) return;
  if (${on}) {
    el.setAttribute("data-avs-was", el.style.getPropertyValue("visibility"));
    el.style.setProperty("visibility", "hidden", "important");
  } else {
    el.style.setProperty("visibility", el.getAttribute("data-avs-was") || "");
  }
})()`;

/** Mean colour of a PNG, decoded by the page itself: no image decoder in this repo. */
const meanOf = (png: Uint8Array): string => `(async () => {
  const img = new Image();
  img.src = "data:image/png;base64,${Buffer.from(png).toString("base64")}";
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  return { r: r / n, g: g / n, b: b / n };
})()`;

const visible = (u: Box, c: Box): Box | undefined => {
  const x = Math.max(u.x, c.x, 0), y = Math.max(u.y, c.y, 0);
  const r = Math.min(u.x + u.width, c.x + c.width), b = Math.min(u.y + u.height, c.y + c.height);
  return r - x >= 1 && b - y >= 1 ? { x, y, width: r - x, height: b - y } : undefined;
};

/**
 * One sample: seek, measure every text unit, then — text hidden — the mean colour
 * behind each. ponytail: the mean of the backdrop, not its worst patch; a caption
 * over a bright sky and a dark sea averages to grey. Upgrade: a percentile.
 */
export async function sampleAt(page: CompositionPage, atMs: number): Promise<PixelSample> {
  await page.seek(atMs / 1000);
  const m = await page.evaluate<{ drawn: boolean; units: Omit<TextUnit, "bg">[] }>(MEASURE);
  const units: TextUnit[] = [];
  for (const [i, u] of m.units.entries()) {
    const area = visible(u.box, u.clip);
    if (area === undefined) { units.push(u); continue; }
    await page.evaluate(hide(i, true));
    const png = await page.png(area);
    await page.evaluate(hide(i, false));
    units.push({ ...u, bg: await page.evaluate<Rgb>(meanOf(png)) });
  }
  return { atMs, drawn: m.drawn, units };
}
