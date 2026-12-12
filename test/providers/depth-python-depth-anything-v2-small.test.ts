import { describe, expect, test } from "bun:test";
import provider from "@providers/depth/python-depth-anything-v2-small.ts";
import { PYTHON } from "@shared/track-sidecar.ts";

/** The sidecar's 16-bit encoding, called on its own (no model): relative inverse depth in, a grey frame out. */
function toU16(depth: number[][]): number[][] {
  const code = `import json,sys; sys.path.insert(0,"sidecars"); import numpy as np
from track_depth import to_u16
sys.__stdout__.write(json.dumps(to_u16(np.array(json.loads(sys.argv[1]), dtype=np.float32)).tolist()))`;
  const r = Bun.spawnSync([PYTHON, "-I", "-c", code, JSON.stringify(depth)]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

describe("python/depth-anything-v2-small", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("depth");
    expect(provider.meta.id).toBe("python/depth-anything-v2-small");
  });

  // Base and Large of every Depth Anything family are CC-BY-NC (plan 07 §9): Small only.
  test("loads the Small weights and nothing else", () => {
    expect(provider.weights?.({} as never)).toEqual(["depth-anything/Depth-Anything-V2-Small-hf"]);
  });

  test("nearer is brighter, over the full 16-bit range; a flat frame is all zero, not NaN", () => {
    expect(toU16([[0, 1], [2, 4]])).toEqual([[0, 16384], [32768, 65535]]);
    expect(toU16([[3, 3], [3, 3]])).toEqual([[0, 0], [0, 0]]);
  });
});
