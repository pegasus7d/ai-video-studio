import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { chromium } from "playwright-core";
import { DEVANAGARI, FONTS_DIR } from "@shared/brand.ts";
import { findChrome } from "@shared/browser-page.ts";
import { OUT } from "@shared/shorts/cut-args.ts";

/** What lies over a Short: its title in gold with the channel's mark, and the end card. Two see-through pictures. */
const safe = (t: string): string => t.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/\n/gu, "<br>")
  .replace(/\p{Extended_Pictographic}/gu, "<i>$&</i>");
const css = (font: string): string => `
@font-face{font-family:Own;src:url(file://${resolve(FONTS_DIR, "noto-sans-devanagari-devanagari-700-normal.woff2")});}
html,body{margin:0;width:${OUT.width}px;height:${OUT.height}px;overflow:hidden;background:transparent}
body{font-family:"${font}",Own,"${DEVANAGARI.family}",serif;text-align:center}
.g{background:linear-gradient(#fff3cf,#d9b46c 55%,#a9803f);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;
 filter:drop-shadow(0 4px 10px rgba(0,0,0,.95)) drop-shadow(0 0 28px rgba(0,0,0,.8));line-height:1.32;padding:.15em 0}
.g i{font-style:normal;-webkit-text-fill-color:initial;font-family:"Apple Color Emoji"}
.top{position:absolute;inset:0 0 auto;height:520px;background:linear-gradient(rgba(2,8,10,.82),rgba(2,8,10,.55) 60%,rgba(2,8,10,0))}
.title{position:absolute;left:90px;width:900px;top:150px;font-size:82px}
.mark{position:absolute;left:44px;top:44px;width:104px;height:104px;border-radius:50%;opacity:.92;object-fit:cover}
.dim{position:absolute;inset:0;background:rgba(2,8,10,.5)}
.end{position:absolute;left:70px;width:940px;top:1230px;font-size:96px}`;

export async function drawCards(o: { title: string; end: string; font: string; logo?: string | undefined; top: string; card: string }): Promise<void> {
  const mark = o.logo !== undefined && existsSync(o.logo)
    ? `<img class=mark src="data:image/${extname(o.logo) === ".png" ? "png" : "jpeg"};base64,${Buffer.from(await Bun.file(o.logo).arrayBuffer()).toString("base64")}">` : "";
  const browser = await chromium.launch({ executablePath: findChrome(), args: ["--disable-lcd-text", "--hide-scrollbars", "--allow-file-access-from-files"] });
  try {
    const page = await browser.newPage({ viewport: OUT });
    for (const [to, body] of [[o.top, `<div class=top></div>${mark}<div class="title g">${safe(o.title)}</div>`], [o.card, `<div class=dim></div><div class="end g">${safe(o.end)}</div>`]] as const) {
      await page.setContent(`<!doctype html><meta charset=utf-8><style>${css(o.font)}</style>${body}`, { waitUntil: "load" });
      await page.screenshot({ path: to, type: "png", omitBackground: true });
    }
  } finally { await browser.close(); }
}
