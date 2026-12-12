import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { TimelineV1 } from "@core/timeline.ts";
import { presetAss } from "@shared/ass-presets.ts";
import { loadBrand } from "@shared/brand.ts";
import { toComposition } from "@shared/composition.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import kenburns from "@providers/render/ffmpeg-kenburns.ts";

/**
 * Pill captions on EVERY render path a profile routes, not only the browser's.
 * run_mxkf2akz (vertical, `ffmpeg/kenburns`) burned one small word at a time with no
 * backing ("more", "by", "days."), because the kit reached only `browser/hyperframes`.
 * A renderer a profile routes that has no case here fails the first test.
 */
const kit = loadBrand();
const words = "light from the sun is scattered more by the air on clear days".split(" ")
  .map((text, i) => ({ text, startMs: 200 + i * 300, endMs: 200 + i * 300 + 260 }));
const film = (w: number, h: number) => TimelineV1.parse({
  version: 1, canvas: { width: w, height: h, fps: 30 }, assets: { i: "i.png" },
  segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [{ id: "s0", assetId: "i", startMs: 0, durationMs: 4000, from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } }],
    captions: words }],
  audio: [],
});

const ff = await resolveFfmpeg().catch(() => undefined);
const routed = [...new Set(readdirSync("profiles").filter((f) => f.endsWith(".yaml"))
  .flatMap((f) => ((parse(readFileSync(join("profiles", f), "utf8")) as { route?: { render?: string[] } }).route?.render ?? [])))]
  .filter((id) => !id.startsWith("mock/"));

/** Each renderer's caption groups, as word lists, for a 9:16 film with the default kit. */
const GROUPS: Record<string, () => string[][]> = {
  "browser/hyperframes": () => {
    const html = toComposition(film(1080, 1920), { assetBase: ".", brand: kit });
    const cls = `clip cue preset ${kit.captions.style}`;
    expect(html).toContain(`class="${cls}"`);
    return [...html.matchAll(new RegExp(`<div id="cue-\\d+" class="${cls}"[\\s\\S]*?</span></div>`, "gu"))]
      .map((m) => [...m[0].matchAll(/<b [^>]*>([^<]*)<\/b>/gu)].map((b) => b[1] ?? ""));
  },
  "ffmpeg/kenburns": () => {
    // One event per word (layer 1, pill text); a group's words share its start time.
    const groups = new Map<string, string[]>();
    for (const l of presetAss(words, { width: 1080, height: 1920 }, kit, "pill").split("\n").filter((x) => x.startsWith("Dialogue: 1,"))) {
      const start = l.split(",")[1] ?? "";
      groups.set(start, [...(groups.get(start) ?? []), l.split(",").slice(9).join(",").replace(/\{[^}]*\}/gu, "")]);
    }
    return [...groups.values()];
  },
};

describe("pill captions on every render path", () => {
  test("every renderer a profile routes has a case here", () => {
    expect(routed.length).toBeGreaterThan(1);
    for (const id of routed) expect(Object.keys(GROUPS)).toContain(id);
  });

  for (const [id, groups] of Object.entries(GROUPS)) {
    test(`${id}: groups of two to four words, every word once, in order`, () => {
      const g = groups();
      expect(g.flat()).toEqual(words.map((w) => w.text));
      for (const line of g) expect(line.length).toBeLessThanOrEqual(4);
      expect(g.filter((line) => line.length >= 2).length).toBe(g.length);
    });
  }

  test("ffmpeg/kenburns takes the kit's pill when a profile names no caption mode", () => {
    const p = kenburns.params.parse({ crf: 28, preset: "veryfast", captions: true, fit: "blur" });
    expect(p.brand).toBe("neutral");
    expect(p.captionMode).toBeUndefined();
  });

  const withLibass = ff?.hasLibass === true ? test : test.skip;
  withLibass("burned by ffmpeg: the spoken word sits on the kit's highlight, large, above a Short's bottom quarter", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pill-ass-"));
    const ass = join(dir, "c.ass");
    writeFileSync(ass, presetAss(words, { width: 360, height: 640 }, kit, "pill"));
    // 0.65 s: "from", the second word, is being said.
    const res = Bun.spawnSync([ff?.path ?? "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=0x203040:s=360x640:d=1",
      "-vf", `subtitles=filename=${ass}`, "-ss", "0.65", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const px = res.stdout;
    expect(px.length).toBe(360 * 640 * 3);
    // The kit's own highlight, not a pinned hex: the colour is the owner's to change.
    const hex = (i: number): number => parseInt(kit.colours.highlight.slice(i, i + 2), 16);
    const [hr, hg, hb] = [hex(1), hex(3), hex(5)];
    const lit: number[] = [];
    for (let i = 0; i < px.length; i += 3) {
      if (Math.abs(px[i]! - hr) < 12 && Math.abs(px[i + 1]! - hg) < 12 && Math.abs(px[i + 2]! - hb) < 12) lit.push(i / 3);
    }
    // The pill is the spoken word's own size now, not BorderStyle 3's oversized box.
    expect(lit.length).toBeGreaterThan(360 * 640 * 0.002);
    const rows = lit.map((p) => Math.floor(p / 360));
    expect(Math.max(...rows)).toBeLessThanOrEqual(640 * 0.75);
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(640 * 0.03);
  }, 30_000);
});
