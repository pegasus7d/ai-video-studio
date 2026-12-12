import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRig } from "@shared/character/rig.ts";
import { sheetCommands } from "@shared/character/sheet.ts";

/**
 * A `portrait` rig is a character sheet, not a drawing (ADR 0026): a generic prompt and
 * a seed make the front view once per channel; edit mode makes every other pose from
 * that front view, so the face stays the same person.
 */
const root = (yaml: string) => {
  const dir = mkdtempSync(join(tmpdir(), "rig-"));
  mkdirSync(join(dir, "host"));
  writeFileSync(join(dir, "host", "rig.yaml"), yaml);
  return dir;
};
const SHEET = `kind: portrait
prompt: a friendly presenter, head and shoulders
seed: 11
size: 1024
poses:
  left: three-quarter view facing left
  point: pointing to one side
`;

describe("portrait rig", () => {
  test("the shipped presenter is a portrait rig with a generic prompt", () => {
    const rig = loadRig("presenter");
    if (rig.kind !== "portrait") throw new Error("expected a portrait rig");
    expect(rig.portraitPath).toBe(join("characters", "presenter", "sheet", "front.png"));
    // Neutral and topic-free: no brand, no product, no subject matter.
    expect(rig.prompt).not.toMatch(/examplecorp|logo|retail|store|history|crime/iu);
    expect(Object.keys(rig.poses).length).toBeGreaterThanOrEqual(3);
  });

  test("loads before the sheet exists: the images are made later, by `avs character sheet`", () => {
    const rig = loadRig("host", root(SHEET));
    expect(rig.kind).toBe("portrait");
  });

  test("a pose name must be a file-safe id", () => {
    expect(() => loadRig("host", root(`${SHEET}  "../x": nope\n`))).toThrow();
  });
});

describe("sheetCommands", () => {
  const rig = loadRig("host", root(SHEET));
  if (rig.kind !== "portrait") throw new Error("expected a portrait rig");
  const cmds = sheetCommands(rig, "/venv/bin");

  test("the front view first, from the prompt and seed, text-to-image", () => {
    const [front] = cmds;
    expect(front!.out).toEndWith(join("host", "sheet", "front.png"));
    expect(front!.argv[0]).toBe("/venv/bin/mflux-generate-flux2");
    expect(front!.argv).toContain("--seed");
    expect(front!.argv[front!.argv.indexOf("--seed") + 1]).toBe("11");
    expect(front!.argv[front!.argv.indexOf("--prompt") + 1]).toContain("a friendly presenter");
    expect(front!.argv).not.toContain("--image-paths");
  });

  test("every pose is an edit of the front view, keeping the same face", () => {
    const poses = cmds.slice(1);
    expect(poses.map((c) => c.out.split("/").at(-1))).toEqual(["left.png", "point.png"]);
    for (const c of poses) {
      expect(c.argv[0]).toBe("/venv/bin/mflux-generate-flux2-edit");
      expect(c.argv[c.argv.indexOf("--image-paths") + 1]).toBe(cmds[0]!.out);
      expect(c.argv[c.argv.indexOf("--prompt") + 1]).toMatch(/same character.*three-quarter|same character.*pointing/su);
    }
  });

  test("only the Apache-2.0 FLUX.2-klein-4B build, never the non-commercial 9B", () => {
    for (const c of cmds) {
      expect(c.argv.join(" ")).toContain("--base-model flux2-klein-4b");
      expect(c.argv.join(" ")).not.toMatch(/9b/iu);
    }
  });
});
