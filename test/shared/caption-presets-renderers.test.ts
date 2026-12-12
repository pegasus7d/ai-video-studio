import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetAss } from "@shared/ass-presets.ts";
import { FONTS_DIR, fontFile, loadBrand } from "@shared/brand.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { presetHtml } from "@shared/composition/caption-preset-html.ts";
import { CAPTION_PRESETS, placeCaptions, PRESET } from "@shared/composition/caption-presets.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * Owner feedback on run_mxkhpf9a (9:16, ffmpeg/kenburns): the spoken word's box was a flat,
 * washed-out SQUARE, low, overrunning the word, and neighbours were cut ("The ‘ocket",
 * "-s—and"). These are that demo's own words, as Whisper timed them into cues.
 */
const DEMO = "The rocket ignites, surging upward at 160 km -h within seconds. As it ascends, it sheds outer stages, each burning out and separating to reduce weight, maximizing efficiency. Once in the thinner atmosphere above 100 km, the engines keep firing. The rocket reaches orbital speed—about 7 .8 km -s—and follows a precise path to match the desired orbit. Then, it deploys its satellite or payload into place."
  .split(" ").map((text, i) => ({ text, startMs: 300 + i * 320, endMs: 300 + i * 320 + 280 }));
const kit = loadBrand();
// The pill tests need a pill that differs from the white glyphs; the default kit's is white now.
const pillKit = { ...kit, colours: { ...kit.colours, highlight: "#7c3aed" } };
const TALL = { width: 1080, height: 1920 };
const ff = await resolveFfmpeg().catch(() => undefined);

describe("browser and libass draw the same thing in the same place", () => {
  for (const preset of CAPTION_PRESETS) {
    test(`${preset}: every word's left and baseline, and every pill and plate, agree`, () => {
      const zone = captionZone(TALL, "bottom", []);
      const placed = placeCaptions(DEMO, TALL, zone, kit, preset);
      const ass = presetAss(DEMO, TALL, kit, preset);
      const html = presetHtml(placed, kit, preset).cues;
      expect(ass).not.toMatch(/^Style: [^\n]*,3,/mu);
      const m = placed.metrics;
      for (const [i, g] of placed.groups.entries()) {
        // Everything in the page is placed inside the group's span; add its offset back.
        const span = new RegExp(`id="cue-${i}"[^>]*><span style="left:([\\d.-]+)px;top:([\\d.-]+)px`, "u").exec(html);
        expect(span).not.toBeNull();
        const [ox, oy] = [Number(span![1]), Number(span![2])];
        for (const [j, w] of g.words.entries()) {
          const b = new RegExp(`id="cue-${i}-w${j}"[^>]*style="left:([\\d.-]+)px;top:([\\d.-]+)px`, "u").exec(html);
          expect(b).not.toBeNull();
          expect(ox + Number(b![1])).toBeCloseTo(w.x, 0);
          expect(oy + Number(b![2]) + m.ascent * g.size).toBeCloseTo(w.baseline, 0);
          const at = `\\an7\\pos(${w.x.toFixed(1)},${(w.baseline - m.winAscent * g.size).toFixed(1)})`;
          // pop's lit word is placed by its centre, which it grows about; the others by their top left.
          const centre = `\\an5\\pos(${(w.x + w.width / 2).toFixed(1)},${(w.baseline + (m.winDescent - m.winAscent) / 2 * g.size).toFixed(1)})`;
          expect(ass.includes(at) || (preset === "pop" && ass.includes(centre))).toBe(true);
        }
        for (const [j, p] of g.pills.entries()) {
          const b = new RegExp(`id="cue-${i}-p${j}" class="pill" style="left:([\\d.-]+)px;top:([\\d.-]+)px;width:([\\d.]+)px;height:([\\d.]+)px;border-radius:([\\d.]+)px`, "u").exec(html);
          const got = [ox + Number(b![1]), oy + Number(b![2]), Number(b![3]), Number(b![4]), Number(b![5])];
          for (const [k, v] of [p.x, p.y, p.w, p.h, p.r].entries()) expect(Math.abs((got[k] ?? 0) - v)).toBeLessThan(0.15);
          expect(ass).toContain(`\\an7\\pos(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
        }
        if (g.plate !== undefined) {
          const p = g.plate;
          expect(html).toContain(`<span style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;width:${p.w.toFixed(1)}px;height:${p.h.toFixed(1)}px;border-radius:${p.r.toFixed(1)}px`);
          expect(ass).toContain(`\\an7\\pos(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
        }
      }
      if (preset !== "pop") expect(ass).toMatch(/\\p1\}m [\d.]+ 0 l [\d.]+ 0 b /u);
    });
  }

  const withLibass = ff?.hasLibass === true ? test : test.skip;
  withLibass("libass burns the pill where the layout put it, in the kit's face", () => {
    const canvas = { width: 540, height: 960 };
    const dir = mkdtempSync(join(tmpdir(), "preset-ass-"));
    writeFileSync(join(dir, "c.ass"), presetAss(DEMO, canvas, pillKit, "pill"));
    // 0.75 s: "rocket", the second word, is being said.
    const res = Bun.spawnSync([ff?.path ?? "ffmpeg", "-v", "error", "-f", "lavfi", "-i", `color=c=0x808080:s=${canvas.width}x${canvas.height}:d=1`,
      "-vf", `subtitles=filename=${join(dir, "c.ass")}:fontsdir=${FONTS_DIR}`, "-ss", "0.75", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const px = res.stdout;
    const hi = [1, 3, 5].map((i) => parseInt(pillKit.colours.highlight.slice(i, i + 2), 16));
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const o = (y * canvas.width + x) * 3;
        if (hi.every((c, k) => Math.abs((px[o + k] ?? 0) - c) < 12)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      }
    }
    const g = placeCaptions(DEMO, canvas, captionZone(canvas, "bottom", []), pillKit, "pill").groups[0]!;
    const [pill, word] = [g.pills[1]!, g.words[1]!];
    expect(Math.abs(x0 - pill.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(x1 + 1 - (pill.x + pill.w))).toBeLessThanOrEqual(2);
    expect(Math.abs(y0 - pill.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(y1 + 1 - (pill.y + pill.h))).toBeLessThanOrEqual(2);
    // The white glyphs of "rocket": padded inside the pill, as wide as Poppins 800 says (a fallback face is not).
    let [i0, i1] = [Infinity, -1];
    for (let y = Math.ceil(pill.y); y < pill.y + pill.h; y++) {
      for (let x = Math.ceil(pill.x); x < pill.x + pill.w; x++) {
        const o = (y * canvas.width + x) * 3;
        if ((px[o] ?? 0) > 235 && (px[o + 1] ?? 0) > 235 && (px[o + 2] ?? 0) > 235) [i0, i1] = [Math.min(i0, x), Math.max(i1, x)];
      }
    }
    expect(i0 - pill.x).toBeGreaterThan(0.6 * PRESET.padX * g.size);
    expect(pill.x + pill.w - i1).toBeGreaterThan(0.6 * PRESET.padX * g.size);
    expect(Math.abs(i1 + 1 - i0 - word.width)).toBeLessThan(0.08 * word.width);
    expect(fontFile(pillKit.fonts.caption)).toBe("poppins-latin-800-normal.woff2");
  });
});
