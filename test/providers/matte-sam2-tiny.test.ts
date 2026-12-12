import { describe, expect, test } from "bun:test";
import provider from "@providers/matte/sam2-tiny.ts";
import { PYTHON } from "@shared/track-sidecar.ts";

/** The sidecar's prompt choice, called on its own: poses per sampled frame, null = none. */
function steadyPrompt(poses: ReadonlyArray<number[][] | null>): unknown {
  const code = `import json,sys; sys.path.insert(0,"sidecars"); from track_matte import steady_prompt; sys.__stdout__.write(json.dumps(steady_prompt(json.loads(sys.argv[1]))))`;
  const r = Bun.spawnSync([PYTHON, "-c", code, JSON.stringify(poses)]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

describe("sam2/tiny", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("matte");
    expect(provider.meta.id).toBe("sam2/tiny");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // One false pose on a test pattern (frame 25 of 60, visibility 0.9) once made SAM
  // matte 4 % of every frame of a clip with nobody in it (docs/experiments.md, track).
  test("a pose seen on one frame alone prompts nothing: a clip with no person stays unresolved", () => {
    const p = [[10, 20]];
    expect(steadyPrompt([null, p, null, null, p, null])).toBeNull();
  });

  test("the prompt is the first frame of a pose held for three sampled frames", () => {
    const [a, b, c] = [[[1, 1]], [[2, 2]], [[3, 3]]];
    expect(steadyPrompt([null, a, null, a, b, c, c])).toEqual([3, a]);
  });
});
