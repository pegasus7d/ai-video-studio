import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRig } from "@shared/character/rig.ts";
import { GESTURES } from "@core/timeline-character.ts";

/** `characters/<id>/rig.yaml`: a rig that names a part its drawing lacks must not load. */
describe("loadRig", () => {
  test("every character in the tree loads", () => {
    for (const id of readdirSync("characters")) expect(loadRig(id).id).toBe(id);
  });

  test("an SVG rig defines every gesture the shot designer may name, and idle", () => {
    const rig = loadRig("pip");
    if (rig.kind !== "svg") throw new Error("pip is an SVG rig");
    for (const g of GESTURES) expect(rig.gestures[g]).toBeDefined();
    expect(rig.poses["idle"]).toBeDefined();
  });

  const broken = (yaml: string, svg = readFileSync("characters/pip/rig.svg", "utf8")) => {
    const root = mkdtempSync(join(tmpdir(), "rig-"));
    mkdirSync(join(root, "bad"));
    writeFileSync(join(root, "bad", "rig.yaml"), yaml);
    writeFileSync(join(root, "bad", "rig.svg"), svg);
    return () => loadRig("bad", root);
  };
  const pip = readFileSync("characters/pip/rig.yaml", "utf8");

  test("a gesture moving a part the drawing does not have fails, naming the part", () => {
    expect(broken(pip.replace("nod:     [[150, { head: 12 }]", "nod:     [[150, { tail: 12 }]"))).toThrow(/tail/u);
  });

  test("a missing gesture fails, naming it", () => {
    expect(broken(pip.replace(/^ {2}shrug:.*$/mu, ""))).toThrow(/shrug/u);
  });

  test("a mouth shape the drawing lacks fails", () => {
    expect(broken(pip, readFileSync("characters/pip/rig.svg", "utf8").replace('id="mouth-2"', 'id="m2"'))).toThrow(/mouth-2/u);
  });
});
