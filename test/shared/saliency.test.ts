import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { focusFromGray, focusOf } from "@shared/saliency.ts";

/**
 * Where a split shot pushes to: the busiest part of the picture, leaning to the
 * centre. No model — edges on a 64-pixel thumbnail.
 */
const W = 64, H = 36;
const blank = () => new Uint8Array(W * H).fill(90);
/** A checkerboard patch centred on (cx, cy) in thumbnail pixels. */
const patch = (g: Uint8Array, cx: number, cy: number, r = 5) => {
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) g[y * W + x] = (x + y) % 2 === 0 ? 255 : 0;
  return g;
};

describe("focusFromGray", () => {
  test("a flat picture focuses on its centre", () => {
    const f = focusFromGray(blank(), W, H);
    expect(f.x).toBeCloseTo(0.5, 1);
    expect(f.y).toBeCloseTo(0.5, 1);
  });

  test("detail in the top right pulls the focus there", () => {
    const f = focusFromGray(patch(blank(), 50, 9), W, H);
    expect(f.x).toBeGreaterThan(0.65);
    expect(f.y).toBeLessThan(0.4);
  });

  test("detail in the lower left pulls it there", () => {
    const f = focusFromGray(patch(blank(), 12, 27), W, H);
    expect(f.x).toBeLessThan(0.35);
    expect(f.y).toBeGreaterThan(0.6);
  });

  test("two equal patches: the one nearer the centre wins", () => {
    // The window covers the central patch and leans to the centre; the corner one is ignored.
    const f = focusFromGray(patch(patch(blank(), 6, 6, 3), 38, 20, 3), W, H);
    expect(f.x).toBeGreaterThan(0.4);
    expect(f.y).toBeGreaterThan(0.4);
  });
});

/** An 8-bit grey PNG, so the file path goes through ffmpeg like a real picture. */
function greyPng(g: Uint8Array, w: number, h: number): Buffer {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = g[y * w + x]!;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("focusOf a file", () => {
  test("reads the picture through ffmpeg and finds the same corner", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-sal-"));
    try {
      // 4x the thumbnail, so the scale-down is exercised.
      const big = new Uint8Array(W * 4 * H * 4).fill(90);
      for (let y = 20; y < 60; y++) for (let x = 190; x < 236; x++) big[y * W * 4 + x] = (x + y) % 2 === 0 ? 255 : 0;
      const path = join(dir, "p.png");
      writeFileSync(path, greyPng(big, W * 4, H * 4));
      const f = await focusOf(path);
      expect(f.x).toBeGreaterThan(0.65);
      expect(f.y).toBeLessThan(0.4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("an unreadable file falls back to the centre rather than failing the film", async () => {
    expect(await focusOf("/nonexistent/x.png")).toEqual({ x: 0.5, y: 0.5 });
  });
});
