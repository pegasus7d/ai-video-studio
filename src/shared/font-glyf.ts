/**
 * Each glyph's vertical extent (yMin, yMax, font units) from a woff2's TRANSFORMED glyf
 * table (WOFF2 §5.1): the outlines' own ascender and descender lines, which the hhea and
 * win metrics are not — Poppins's hhea ascent is 1.05 em, its "d" reaches 0.789 em.
 *
 * Decodes only what the extents need: point deltas of simple glyphs (the triplet
 * encoding), explicit boxes from the bbox stream, and enough of each composite record to
 * keep the streams in step. Hinting instructions are skipped, never read.
 */
export function glyphYExtents(t: DataView): Array<{ yMin: number; yMax: number }> {
  const numGlyphs = t.getUint16(4);
  const sizes = Array.from({ length: 7 }, (_, i) => t.getUint32(8 + i * 4));
  const starts: number[] = [];
  let at = 36;
  for (const n of sizes) { starts.push(at); at += n; }
  const [nContour = 0, nPoints = 0, flags = 0, glyphs = 0, composite = 0, bbox = 0] = starts;
  const s = { nContour, nPoints, flags, glyphs, composite, bbox: bbox + 4 * Math.floor((numGlyphs + 31) / 32) };
  const u8 = (k: keyof typeof s): number => t.getUint8(s[k]++);
  const u16 = (k: keyof typeof s): number => { const v = t.getUint16(s[k]); s[k] += 2; return v; };
  const i16 = (k: keyof typeof s): number => { const v = t.getInt16(s[k]); s[k] += 2; return v; };
  const u255 = (k: keyof typeof s): number => {
    const c = u8(k);
    return c === 253 ? u16(k) : c === 255 ? u8(k) + 253 : c === 254 ? u8(k) + 506 : c;
  };
  const explicit = (g: number): boolean => (t.getUint8(bbox + (g >> 3)) & (0x80 >> (g & 7))) !== 0;
  const sign = (f: number, v: number): number => ((f & 1) !== 0 ? v : -v);

  const out: Array<{ yMin: number; yMax: number }> = [];
  for (let g = 0; g < numGlyphs; g++) {
    const contours = i16("nContour");
    let box = { yMin: 0, yMax: 0 };
    if (contours > 0) {
      let points = 0;
      for (let c = 0; c < contours; c++) points += u255("nPoints");
      let y = 0, yMin = Infinity, yMax = -Infinity;
      for (let p = 0; p < points; p++) {
        const f = u8("flags") & 0x7f;
        const b = (): number => u8("glyphs");
        let dy: number;
        if (f < 10) dy = sign(f, ((f & 14) << 7) + b());
        else if (f < 20) { b(); dy = 0; }
        else if (f < 84) dy = sign(f >> 1, 1 + (((f - 20) & 0x0c) << 2) + (b() & 0x0f));
        else if (f < 120) { b(); dy = sign(f >> 1, 1 + ((((f - 84) % 12) >> 2) << 8) + b()); }
        else if (f < 124) { b(); const b2 = b(); dy = sign(f >> 1, ((b2 & 0x0f) << 8) + b()); }
        else { b(); b(); dy = sign(f >> 1, (b() << 8) + b()); }
        y += dy;
        yMin = Math.min(yMin, y);
        yMax = Math.max(yMax, y);
      }
      u255("glyphs"); // instruction length; the instructions live in their own stream
      box = { yMin, yMax };
    } else if (contours < 0) {
      let more = true, instructions = false;
      while (more) {
        const f = u16("composite");
        s.composite += 2 + ((f & 1) !== 0 ? 4 : 2) + ((f & 8) !== 0 ? 2 : (f & 0x40) !== 0 ? 4 : (f & 0x80) !== 0 ? 8 : 0);
        more = (f & 0x20) !== 0;
        instructions ||= (f & 0x100) !== 0;
      }
      if (instructions) u255("glyphs");
    }
    if (explicit(g)) {
      i16("bbox"); const yMin = i16("bbox"); i16("bbox"); const yMax = i16("bbox");
      box = { yMin, yMax };
    }
    out.push(box);
  }
  return out;
}
