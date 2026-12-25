import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { audioFilter } from "@shared/audio-graph.ts";
import { mixdown } from "@shared/duck.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { readMonoPcm } from "@shared/wav.ts";

/**
 * The bed steps back while the voice speaks and comes back when it stops (ADR 0035).
 * The graph is asserted by listening to it: a well-formed sidechain can still end the
 * film with the last word, because the filter stops at its SHORTER input.
 */
const ffmpeg = (await resolveFfmpeg()).path;
const voice = { role: "narration" as const };
const bed = { role: "music" as const };

describe("mixdown", () => {
  test("no bed: the plain mix, exactly as it was", () => {
    expect(mixdown([voice, voice], ["[d0]", "[d1]"])).toBe("[d0][d1]amix=inputs=2:normalize=0");
  });

  test("a bed with nothing over it is not ducked", () => {
    expect(mixdown([bed], ["[d0]"])).toBe("[d0]amix=inputs=1:normalize=0");
  });

  test("a bed under a voice is ducked by the voice", () => {
    expect(mixdown([voice, bed], ["[d0]", "[d1]"])).toContain("sidechaincompress");
  });

  test("the bed drops under speech, recovers after it, and plays to its own end", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-duck-"));
    const [v, b, out] = ["v.wav", "b.wav", "out.wav"].map((n) => join(dir, n)) as [string, string, string];
    // A 1 kHz "voice" for 2 s, over an 8 s bed at 200 Hz.
    await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=1000:duration=2", "-ar", "24000", v]);
    await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=frequency=200:duration=8", "-ar", "48000", "-ac", "2", b]);
    const graph = `[0:a]adelay=2000|2000[d0];[1:a]anull[d1];${mixdown([voice, bed], ["[d0]", "[d1]"])},lowpass=f=300:p=2,lowpass=f=300:p=2[a]`;
    await runOrThrow(ffmpeg, ["-y", "-i", v, "-i", b, "-filter_complex", graph, "-map", "[a]", out]);

    const pcm = await readMonoPcm(ffmpeg, out, 24_000);
    const db = (from: number, to: number): number => {
      const s = pcm.subarray(from * 24_000, to * 24_000);
      return 10 * Math.log10(s.reduce((sum, x) => sum + x * x, 0) / s.length);
    };
    expect(pcm.length / 24_000).toBeCloseTo(8, 1);
    expect(db(1, 1.9) - db(3, 3.9)).toBeGreaterThan(4);   // under the voice
    expect(db(1, 1.9) - db(3, 3.9)).toBeLessThan(14);     // stepped back, not gone
    expect(Math.abs(db(1, 1.9) - db(6, 7.5))).toBeLessThan(1); // back after it
  }, 60_000);

  test("the browser renderer's graph ducks too: one mix rule, not two", () => {
    const t = (id: string, role: "narration" | "music") => ({ id, assetId: id, role, startMs: 0, gainDb: 0 });
    expect(audioFilter([t("n", "narration"), t("bed", "music")])).toContain("sidechaincompress");
  });
});
