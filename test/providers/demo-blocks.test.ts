import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { findChrome, openComposition, type CompositionPage } from "@shared/browser-page.ts";
import { landed, zoomView } from "@shared/demo-zoom.ts";

/**
 * The demo blocks, drawn by Chrome (plan 07 S8 golden): at the zoom's hold the
 * clicked point is within 2 % of the centre of the frame, and the cursor's tip is
 * on it at the click. Measured from the page's own layout after GSAP has moved it,
 * so the block's arithmetic is held to `demo-zoom.ts`, which the rules read.
 *
 * S5's builder is not on this branch, so the page is built here the way S5 builds it
 * (`.el > .in` host, `window.__blocks[id](tl, host, p, at, dur, s)`, sync in film
 * seconds), plus the one thing S5 does not do yet: `data-track` gets its asset's URL.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;
const W = 1280, H = 720;

interface Mounted { id: string; blockId: string; params: Record<string, unknown>; at: number; dur: number; sync: Record<string, number> }

function page(dir: string, blocks: Mounted[], tracks: Record<string, string>): string {
  const html = (id: string) => readFileSync(join("compositions/blocks", id, "block.html"), "utf8");
  const defaults = (id: string) => Object.fromEntries(Object.entries(
    (parse(readFileSync(join("compositions/blocks", id, "block.yaml"), "utf8")) as { variables: Record<string, { default: unknown }> })
      .variables).map(([k, v]) => [k, v.default]));
  const used = [...new Set(blocks.map((b) => b.blockId))];
  const els = blocks.map((b, i) => {
    const p = { ...defaults(b.blockId), ...b.params };
    const inner = (/<template>([\s\S]*)<\/template>/u.exec(html(b.blockId))?.[1] ?? "")
      .replace(/data-var="(\w+)"><\/(\w+)>/gu, (_, n: string, tag: string) => `data-var="${n}">${String(p[n] ?? "")}</${tag}>`)
      .replace(/data-track="(\w+)"/gu, (_, n: string) => `data-track="${n}" src="${tracks[n] ?? ""}"`);
    return `<div class="el" id="${b.id}" style="z-index:${i}"><div class="in" id="${b.id}i">${inner}</div></div>`;
  }).join("");
  const mounts = blocks.map((b) => `window.__blocks["${b.blockId}"](timeline, document.getElementById("${b.id}i"), ` +
    `${JSON.stringify({ ...defaults(b.blockId), ...b.params })}, ${b.at}, ${b.dur}, ${JSON.stringify(b.sync)});`).join("\n");
  const file = join(dir, "index.html");
  writeFileSync(file, `<!doctype html><html><head><script src="vendor/gsap.min.js"></script>
<style>body{margin:0} #root{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.el{position:absolute;inset:0;overflow:hidden}.in{position:absolute;inset:0}</style>
${used.map((id) => html(id).replace(/<template>[\s\S]*<\/template>/u, "")).join("\n")}</head>
<body><div id="root">${els}</div><script>
window.__timelines = window.__timelines || {}; const timeline = gsap.timeline({ paused: true });
${mounts}
window.__timelines.main = timeline;</script></body></html>`);
  return file;
}

const target = { x: 0.3, y: 0.4 };
const corner = { x: 0.04, y: 0.06 };
let dir = "";
let browser: CompositionPage;

beforeAll(async () => {
  if (chrome === undefined) return;
  dir = mkdtempSync(join(tmpdir(), "avs-demo-blocks-"));
  mkdirSync(join(dir, "vendor"));
  copyFileSync(join("node_modules", "gsap", "dist", "gsap.min.js"), join(dir, "vendor", "gsap.min.js"));
  writeFileSync(join(dir, "screen.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
    `<rect width="100%" height="100%" fill="#f4f5f7"/><rect x="40" y="30" width="300" height="40" fill="#cfd4dc"/></svg>`);
  const file = page(dir, [
    { id: "z1", blockId: "focus-zoom", params: { targetX: target.x, targetY: target.y, scale: 1.8 }, at: 0, dur: 4, sync: { zoom: 0.5, back: 3 } },
    { id: "z2", blockId: "focus-zoom", params: { targetX: corner.x, targetY: corner.y, scale: 2 }, at: 4, dur: 2, sync: { zoom: 4.2, back: 9 } },
    { id: "c1", blockId: "callout", params: { x: 0.5, y: 0.5, label: "Export" }, at: 1.2, dur: 1.5, sync: { in: 1.2 } },
    { id: "k1", blockId: "cursor", params: { fromX: 0.7, fromY: 0.8, toX: 0.5, toY: 0.5, size: 0.05 }, at: 0, dur: 4, sync: { click: 1.2 } },
  ], { screen: "screen.svg" });
  browser = await openComposition({ url: `file://${file}`, width: W, height: H, executablePath: chrome });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

/** Where a point of the screenshot is drawn now, as a fraction of the frame. */
async function drawnAt(el: string, p: { x: number; y: number }) {
  const r = await browser.rect(`#${el} [data-track=screen]`);
  if (r === undefined) throw new Error(`no screen in ${el}`);
  return { x: (r.x + p.x * r.width) / W, y: (r.y + p.y * r.height) / H };
}

describe("focus-zoom, drawn", () => {
  withChrome("before the push the whole screen is in frame", async () => {
    await browser.seek(0.2);
    const r = await browser.rect("#z1 [data-track=screen]");
    expect(r).toEqual({ x: 0, y: 0, width: W, height: H });
  });

  withChrome("at the zoom's hold the target is within 2 % of centre", async () => {
    await browser.seek(1.5);
    const at = await drawnAt("z1", target);
    expect(Math.abs(at.x - 0.5)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(at.y - 0.5)).toBeLessThanOrEqual(0.02);
  });

  withChrome("a corner target lands where demo-zoom.ts says it does, which is what zoom_off_target reads", async () => {
    await browser.seek(5);
    const at = await drawnAt("z2", corner);
    const want = landed(corner, zoomView(corner, 2));
    expect(Math.abs(at.x - want.x)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(at.y - want.y)).toBeLessThanOrEqual(0.005);
  });

  withChrome("it returns to the whole screen at `back`", async () => {
    await browser.seek(3.8);
    expect(await browser.rect("#z1 [data-track=screen]")).toEqual({ x: 0, y: 0, width: W, height: H });
  });
});

describe("cursor and callout, drawn", () => {
  withChrome("the cursor's tip is on the point at the click, at its size", async () => {
    await browser.seek(1.2);
    const tip = await browser.evaluate<{ x: number; y: number; h: number }>(
      `(() => { const r = document.querySelector("#k1 .cur-arrow").getBoundingClientRect();
        return { x: r.x + r.width * 3 / 24, y: r.y + r.height * 2 / 24, h: r.height }; })()`);
    expect(Math.abs(tip.x / W - 0.5)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(tip.y / H - 0.5)).toBeLessThanOrEqual(0.005);
    expect(tip.h / H).toBeCloseTo(0.05, 2);
  });

  withChrome("before the glide the cursor waits where it came from", async () => {
    await browser.seek(0.1);
    const r = await browser.rect("#k1 .cur-arrow");
    expect(Math.abs((r!.x + r!.width * 3 / 24) / W - 0.7)).toBeLessThanOrEqual(0.005);
  });

  withChrome("the callout's ring is centred on its point once it is in, with its label", async () => {
    await browser.seek(1.8);
    const r = await browser.rect("#c1 .co-ring");
    expect(Math.abs((r!.x + r!.width / 2) / W - 0.5)).toBeLessThanOrEqual(0.005);
    expect(Math.abs((r!.y + r!.height / 2) / H - 0.5)).toBeLessThanOrEqual(0.005);
    expect(await browser.style("#c1 .co-label", "opacity")).toBe("1");
  });

  withChrome("a frame is the same every time it is drawn", async () => {
    await browser.seek(1.35);
    const a = await browser.png();
    await browser.seek(3.1);
    await browser.seek(1.35);
    expect(Buffer.from(await browser.png()).equals(Buffer.from(a))).toBe(true);
  });
});
