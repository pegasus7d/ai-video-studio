import { describe, expect, test } from "bun:test";
import { encodeArgs } from "@shared/encode.ts";
import provider from "@providers/render/browser-hyperframes.ts";

describe("browser/hyperframes", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("render");
    expect(provider.meta.id).toBe("browser/hyperframes");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  /** The inference audit, B5: this renderer wrote 66 kb/s mono with the index at the end. */
  test("encodes an upload: index first, 320k stereo, the frame rate and BT.709 stated", () => {
    const args = encodeArgs({ fps: 30, width: 1080, height: 1920, audioPaths: ["n.wav"], mix: "[1:a]anull[a]", crf: 18, preset: "medium", outPath: "o.mp4" });
    const after = (flag: string): string | undefined => args[args.lastIndexOf(flag) + 1];
    expect(after("-movflags")).toBe("+faststart");
    expect([after("-b:a"), after("-ac"), after("-r")]).toEqual(["320k", "2", "30"]);
    // The screenshots are JPEG, BT.601 full range: converted, not only relabelled.
    expect(after("-filter_complex")).toContain("out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv");
    expect(args.at(-1)).toBe("o.mp4");
  });

  test("a film with no sound maps no audio", () => {
    const args = encodeArgs({ fps: 30, width: 16, height: 16, audioPaths: [], mix: undefined, crf: 18, preset: "medium", outPath: "o.mp4" });
    expect(args).not.toContain("[a]");
    expect(args).not.toContain("-b:a");
  });
});
