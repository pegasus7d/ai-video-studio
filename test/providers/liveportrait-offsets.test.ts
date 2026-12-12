import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The sidecar's keypoint offsets (ADR 0026), called on their own with no model: the
 * values upstream LivePortrait's "lip close <-> open" and blink controls add.
 */
const PY = resolve("sidecars/.venv/bin/python");
function offsets(lip: number, blink: number): { moved: number[][]; same: boolean } {
  const code = `import json,sys; sys.path.insert(0,"sidecars"); import numpy as np
from talk_liveportrait import offsets
e = np.zeros((1, 21, 3), dtype=np.float32)
out = offsets(e, ${lip}, ${blink})
sys.__stdout__.write(json.dumps({"moved": [[k, a, round(float(out[0, k, a]), 6)] for k in range(21) for a in range(3) if out[0, k, a] != 0], "same": bool((e == 0).all())}))`;
  const r = Bun.spawnSync([PY, "-I", "-c", code]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

describe.skipIf(!existsSync(PY))("sidecars/talk_liveportrait.py offsets", () => {
  test("nothing asked, nothing moved", () => {
    expect(offsets(0, 0).moved).toEqual([]);
  });

  test("an open mouth moves only the lip keypoints, by upstream's amounts", () => {
    expect(offsets(100, 0).moved).toEqual([[17, 1, -0.01], [19, 1, 0.1], [19, 2, 0.01]]);
  });

  test("a blink lowers both lids, and the portrait's own keypoints are left as they were", () => {
    const r = offsets(0, 30);
    expect(r.moved).toEqual([[11, 1, -0.03], [13, 1, 0.009], [15, 1, -0.03], [16, 1, 0.009]]);
    expect(r.same).toBe(true);
  });
});
