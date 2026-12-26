import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pickOf, SubjectLibrary, subjectsReady } from "@shared/subject-library.ts";

/** The 3D subject library (ADR 0033): what a model may pick, and what `avs doctor` says is missing. */
const asset = { id: "wolf", file: "wolf.glb", licence: "CC0-1.0", source: "https://example.org/wolf", tags: ["wolf"],
  clips: { run: { action: "Run", frames: 24, loopable: true }, die: { action: "Death", frames: 30, loopable: false } } };
const lib = SubjectLibrary.parse({ assets: [asset] });
const raw = { asset: "wolf", action: "run", camera: "side", placement: "left", scale: 0.4, travel: "none" };

describe("a model's pick is an enum or it is nothing", () => {
  test("a valid pick is kept", () => {
    expect(pickOf(raw, lib.assets)).toEqual(raw as never);
  });
  test("none, an unknown asset, and a reply that is no object are no subject", () => {
    for (const bad of [{ ...raw, asset: "none" }, { ...raw, asset: "dragon" }, undefined, "wolf", null]) expect(pickOf(bad, lib.assets)).toBeUndefined();
  });
  test("the scale is clamped, and a bad enum or number falls to a default, not to a crash", () => {
    expect(pickOf({ ...raw, scale: 9 }, lib.assets)?.scale).toBe(0.8);
    expect(pickOf({ ...raw, scale: 0 }, lib.assets)?.scale).toBe(0.2);
    expect(pickOf({ ...raw, scale: "big", camera: "drone", placement: 4, travel: "sideways" }, lib.assets))
      .toEqual({ ...raw, scale: 0.5, camera: "side", placement: "center", travel: "none" } as never);
  });
  test("an action the asset does not have, or one that does not loop, becomes its first looping clip", () => {
    expect(pickOf({ ...raw, action: "fly" }, lib.assets)?.action).toBe("run");
    expect(pickOf({ ...raw, action: "die" }, lib.assets)?.action).toBe("run");
  });
});

describe("the library refuses what we may not publish or could not run", () => {
  const parse = (over: object) => SubjectLibrary.safeParse({ assets: [{ ...asset, ...over }] }).success;
  test("commercial licences only; CC-BY must carry its credit line", () => {
    expect(parse({ licence: "CC-BY-NC-4.0" })).toBe(false);
    expect(parse({ licence: "CC-BY-4.0" })).toBe(false);
    expect(parse({ licence: "CC-BY-4.0", credit: "Wolf by A, CC BY 4.0" })).toBe(true);
  });
  test("a file stays inside the library's folder, and an asset has a clip that loops", () => {
    expect(parse({ file: "../../etc/passwd.glb" })).toBe(false);
    expect(parse({ clips: { die: asset.clips.die } })).toBe(false);
  });
  test("two assets cannot share an id", () => {
    expect(SubjectLibrary.safeParse({ assets: [asset, asset] }).success).toBe(false);
  });
});

describe("what is missing, said so a person can fix it", () => {
  const dir = mkdtempSync(join(tmpdir(), "avs-subjects-"));
  const saved = { bin: process.env["AVS_BLENDER_BIN"], dir: process.env["AVS_BLENDER_DIR"], assets: process.env["AVS_BLENDER_ASSETS"] };
  delete process.env["AVS_BLENDER_ASSETS"];
  const bin = join(dir, "blender");
  writeFileSync(bin, "#!/bin/sh\n"); chmodSync(bin, 0o755);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    for (const [k, v] of [["AVS_BLENDER_BIN", saved.bin], ["AVS_BLENDER_DIR", saved.dir], ["AVS_BLENDER_ASSETS", saved.assets]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  const ready = (b: string, d = dir) => { process.env["AVS_BLENDER_BIN"] = b; process.env["AVS_BLENDER_DIR"] = d; return subjectsReady(); };

  test("no library, no Blender and a missing model are each named with the fix; everything there is ready", () => {
    const none = ready(bin, join(dir, "nope"));
    expect(none.ok === false && none.reason).toContain("assets.yaml");
    writeFileSync(join(dir, "assets.yaml"), JSON.stringify({ assets: [asset] }));
    const r = ready(join(dir, "no-blender"));
    const reason = r.ok ? "" : r.reason;
    expect(reason).toContain("no-blender");
    expect(reason).toContain("AVS_BLENDER_BIN");
    expect(reason).toContain(join(dir, "wolf.glb"));
    expect(reason).toContain("https://example.org/wolf");
    writeFileSync(join(dir, "wolf.glb"), "x");
    const ok = ready(bin);
    expect(ok.ok && ok.assets.map((a) => a.id)).toEqual(["wolf"]);
  });

  test("the library that ships parses, and only a file not downloaded can be missing from it", () => {
    const r = ready(bin, "models/blender");
    for (const why of r.ok ? [] : r.reason.split("; ")) expect(why).toContain("download it from https://");
  });

  test("the files may sit outside the checkout: AVS_BLENDER_ASSETS", () => {
    process.env["AVS_BLENDER_ASSETS"] = join(dir, "elsewhere");
    try {
      const r = ready(bin);
      expect(r.ok === false && r.reason).toContain(join(dir, "elsewhere", "wolf.glb"));
    } finally { delete process.env["AVS_BLENDER_ASSETS"]; }
  });
});
