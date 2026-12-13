import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { glyphYExtents } from "@shared/font-glyf.ts";

/**
 * A vendored face's real glyph metrics, read from its woff2 (node's own brotli, no font
 * library): what a caption needs to know where each word ends and where its caps sit, so
 * libass and the browser draw a pill the same size in the same place.
 *
 * Vertical metrics are in em: `cell` is what libass calls the font size (OS/2 win
 * ascent + descent, which is why an ASS `Fontsize` of 76 drew a 54 px Poppins), `ascent`
 * the browser's line box (hhea). Kerning is ignored: the Fontsource latin subsets carry
 * an empty GPOS, so advance widths are the whole story.
 */
export interface FontMetrics {
  readonly unitsPerEm: number;
  /** usWinAscent / usWinDescent, em: libass sizes and places a line by these. */
  readonly winAscent: number;
  readonly winDescent: number;
  /** hhea ascender / descender (positive), em: the browser's content box. */
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
  /** The outlines' ascender line ("bdfhklt") and descender line ("gjpqy", positive), em. */
  readonly ascender: number;
  readonly descender: number;
  /** Advance of one character, em; an unmapped one takes the .notdef advance. */
  advance(ch: string): number;
  /** Whether the face maps this character at all. */
  has(ch: string): boolean;
}

const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix"];

/** The woff2's tables, decompressed (glyf stays transformed: font-glyf.ts reads it). */
function woff2Tables(bytes: Buffer): Map<string, DataView> {
  if (bytes.subarray(0, 4).toString("latin1") !== "wOF2") throw new Error("not a woff2 file");
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = head.getUint16(12);
  const compressedLength = head.getUint32(20);
  let o = 48;
  const base128 = (): number => {
    let r = 0;
    for (let i = 0; i < 5; i++) {
      const b = head.getUint8(o++);
      r = r * 128 + (b & 127);
      if ((b & 128) === 0) return r;
    }
    throw new Error("bad UIntBase128");
  };
  const dir: Array<{ tag: string; length: number }> = [];
  for (let i = 0; i < count; i++) {
    const flags = head.getUint8(o++);
    const tag = (flags & 63) === 63 ? bytes.subarray(o, (o += 4)).toString("latin1") : (KNOWN[flags & 63] ?? "?");
    const orig = base128();
    const xf = (flags >> 6) & 3;
    const transformed = tag === "glyf" || tag === "loca" ? xf === 0 : xf !== 0;
    dir.push({ tag, length: transformed ? base128() : orig });
  }
  const data = brotliDecompressSync(bytes.subarray(o, o + compressedLength));
  const tables = new Map<string, DataView>();
  let at = 0;
  for (const t of dir) {
    tables.set(t.tag, new DataView(data.buffer, data.byteOffset + at, t.length));
    at += t.length;
  }
  return tables;
}

/** Codepoint → glyph id, from a format 4 (BMP) cmap subtable. */
function cmap4(t: DataView): Map<number, number> {
  const n = t.getUint16(2);
  for (let i = 0; i < n; i++) {
    const off = t.getUint32(4 + i * 8 + 4);
    if (t.getUint16(off) !== 4) continue;
    const segs = t.getUint16(off + 6) / 2;
    const ends = off + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
    const map = new Map<number, number>();
    for (let s = 0; s < segs; s++) {
      const end = t.getUint16(ends + s * 2), start = t.getUint16(starts + s * 2);
      const delta = t.getInt16(deltas + s * 2), range = t.getUint16(ranges + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        const g = range === 0 ? c + delta : t.getUint16(ranges + s * 2 + range + (c - start) * 2);
        if (g !== 0) map.set(c, (range === 0 ? g : g === 0 ? 0 : g + delta) & 0xffff);
      }
    }
    return map;
  }
  throw new Error("no format 4 cmap");
}

export function readFontMetrics(path: string): FontMetrics {
  const tables = woff2Tables(readFileSync(path));
  const need = (tag: string): DataView => {
    const t = tables.get(tag);
    if (t === undefined) throw new Error(`${path}: no ${tag} table`);
    return t;
  };
  const head = need("head"), hhea = need("hhea"), os2 = need("OS/2"), hmtx = need("hmtx");
  const upm = head.getUint16(18);
  const longMetrics = hhea.getUint16(34);
  const glyphs = cmap4(need("cmap"));
  const ext = glyphYExtents(need("glyf"));
  const reach = (chars: string, pick: (e: { yMin: number; yMax: number }) => number): number =>
    Math.max(...[...chars].map((c) => pick(ext[glyphs.get(c.codePointAt(0) ?? 0) ?? 0] ?? { yMin: 0, yMax: 0 }))) / upm;
  const adv = (g: number): number => hmtx.getUint16(Math.min(g, longMetrics - 1) * 4);
  return {
    unitsPerEm: upm,
    winAscent: os2.getUint16(74) / upm,
    winDescent: os2.getUint16(76) / upm,
    ascent: hhea.getInt16(4) / upm,
    descent: -hhea.getInt16(6) / upm,
    capHeight: os2.getUint16(0) >= 2 ? os2.getInt16(88) / upm : 0.7,
    // ponytail: accented capitals reach higher (À 0.99 em in Poppins); a pill for them grows when a channel needs it.
    ascender: reach("bdfhklt", (e) => e.yMax),
    descender: reach("gjpqy", (e) => -e.yMin),
    advance: (ch) => adv(glyphs.get(ch.codePointAt(0) ?? 0) ?? 0) / upm,
    has: (ch) => glyphs.has(ch.codePointAt(0) ?? 0),
  };
}

const cache = new Map<string, FontMetrics>();
/** One read per face per process. */
export const fontMetrics = (path: string): FontMetrics => {
  const hit = cache.get(path);
  if (hit !== undefined) return hit;
  const m = readFontMetrics(path);
  cache.set(path, m);
  return m;
};

/** A word's advance width, em. */
export const textWidth = (m: FontMetrics, text: string): number => [...text].reduce((w, ch) => w + m.advance(ch), 0);
