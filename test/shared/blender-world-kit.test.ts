import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { SubjectLibrary } from "@shared/subject-library.ts";

/** The scanned world's data (ADR 0038): a new place, light or shot is an entry, so a bad entry must not ship. */
const asset = { id: "wolf", file: "wolf.glb", licence: "CC0-1.0", source: "https://x.org", tags: ["wolf"], clips: { run: { action: "Run", frames: 24, loopable: true } } };
const scan = { file: "cliff.gltf", licence: "CC0-1.0", source: "https://x.org/cliff" };
const ok = (s: object) => SubjectLibrary.safeParse({ assets: [asset], scans: { cliff: { ...scan, ...s } } }).success;

describe("scans sit in the library under the same rules as animals", () => {
  test("a CC0 scan or sky parses; a library without any is unchanged", () => {
    expect(ok({})).toBe(true);
    expect(ok({ file: "sky_4k.hdr" })).toBe(true);
    expect(SubjectLibrary.safeParse({ assets: [asset] }).success).toBe(true);
  });
  test("no non-commercial licence, no CC-BY without its credit, no file outside the folder, no .blend", () => {
    expect(ok({ licence: "CC-BY-NC-4.0" })).toBe(false);
    expect(ok({ licence: "CC-BY-4.0" })).toBe(false);
    expect(ok({ licence: "CC-BY-4.0", credit: "Eagle by A, CC BY 4.0" })).toBe(true);
    expect(ok({ file: "../cliff.gltf" })).toBe(false);
    expect(ok({ file: "cliff.blend" })).toBe(false);
  });
});

describe("models/blender/world.yaml", () => {
  const world = parse(readFileSync("models/blender/world.yaml", "utf8")) as {
    subjects: Record<string, { scan: string }>; moods: Record<string, { sky: string }>;
    settings: Record<string, { pieces: Array<{ scan: string }>; scatter?: Array<{ scan: string }> }>;
    shots: Record<string, { act: string; subject: string; setting: string; mood: string; camera?: unknown; eye?: unknown }>;
  };
  const scans = new Set(Object.keys(SubjectLibrary.parse(parse(readFileSync("models/blender/assets.yaml", "utf8"))).scans));
  test("everything it stands on is in the library, with a licence", () => {
    const used = [...Object.values(world.subjects).map((s) => s.scan), ...Object.values(world.moods).map((m) => m.sky),
      ...Object.values(world.settings).flatMap((s) => [...s.pieces, ...(s.scatter ?? [])].map((p) => p.scan))];
    expect(used.filter((u) => !scans.has(u))).toEqual([]);
  });
  test("a shot names a subject, setting and mood there is, an act the script has, and where its camera stands", () => {
    const script = readFileSync("sidecars/blender_world.py", "utf8");
    const acts = [.../"(\w+)": \w+/gu[Symbol.matchAll](/^ACTS = \{(.*)\}/mu.exec(script)![1]!)].map((m) => m[1]);
    for (const [name, s] of Object.entries(world.shots)) {
      expect([name, s.subject in world.subjects, s.setting in world.settings, s.mood in world.moods, acts.includes(s.act), (s.camera ?? s.eye) !== undefined]).toEqual([name, true, true, true, true, true]);
    }
  });
});
