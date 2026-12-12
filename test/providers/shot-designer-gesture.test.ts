import { describe, expect, test } from "bun:test";
import provider, { beatsSchema, gestureOf, shotDesignerSystem } from "@providers/beats/ollama-qwen-beats.ts";
import { GESTURES } from "@core/timeline-character.ts";

/**
 * The shot designer picks a gesture NAME per line from a closed list, only for a
 * film with a drawn narrator (plan 07 §4.3). Every other film is told exactly what it
 * was told before, to the byte.
 */
describe("gestures in the shot designer", () => {
  test("off by default, and off means the instruction is unchanged", () => {
    expect(provider.params.parse({}).gestures).toBe(false);
    expect(shotDesignerSystem(true, "Everest", false)).toBe(shotDesignerSystem(true, "Everest"));
    expect(shotDesignerSystem(true, "Everest")).not.toContain("narrator");
  });

  test("on, the instruction names every gesture the rig must define, and no other", () => {
    const system = shotDesignerSystem(true, "Everest", true);
    for (const g of GESTURES) expect(system).toContain(`${g} (`);
    const named = [...system.matchAll(/(\w+) \(/gu)].map((m) => m[1]);
    expect(named.sort()).toEqual([...GESTURES].sort());
  });

  test("on, the schema offers exactly the gestures and none; off, it has no gesture field", () => {
    const item = (on: boolean) => (beatsSchema(on) as unknown as { properties: { beats: { items: { properties: Record<string, { enum?: string[] }> } } } })
      .properties.beats.items.properties;
    expect(item(false)["gesture"]).toBeUndefined();
    expect(item(true)["gesture"]?.enum?.sort()).toEqual([...GESTURES, "none"].sort());
  });

  test("a name outside the list, or none, is no gesture — never passed on", () => {
    expect(gestureOf("wave")).toBe("wave");
    expect(gestureOf("none")).toBeUndefined();
    expect(gestureOf("dance")).toBeUndefined();
    expect(gestureOf(3)).toBeUndefined();
  });
});
