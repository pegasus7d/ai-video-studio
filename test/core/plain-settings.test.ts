import { expect, test } from "bun:test";
import { z } from "zod";
import { loadProfile } from "@core/config/load.ts";
import { hasPlain, plainSetting } from "@core/plain-settings.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { allStages, providersFor } from "@core/registry.ts";

/** Owner, 2026-12-27: no tech labels in the panel. Every setting of every tool has a plain label and a line of help. */
test("every setting of every registered tool has a plain label and help", () => {
  const missing = allStages().flatMap((s) => providersFor(s.kind)).flatMap((p) => {
    const schema = z.toJSONSchema(p.params, { unrepresentable: "any", io: "input" }) as { properties?: Record<string, unknown> };
    return Object.keys(schema.properties ?? {}).filter((k) => !hasPlain(p.meta.id, k) || plainSetting(p.meta.id, k).help === "").map((k) => `${p.meta.id}:${k}`);
  });
  expect(missing).toEqual([]);
});

test("the final film's settings are said in words, and the graph carries them", async () => {
  expect(plainSetting("browser/hyperframes", "crf")).toEqual({ label: "Quality", help: "Lower = sharper and a bigger file. 18 is very good, 28 is small." });
  const render = graphOf(await loadProfile("profiles/base.yaml")).nodes.find((n) => n.id === "render");
  const plain = render?.settings[0]?.plain ?? {};
  expect(Object.keys(plain).sort()).toEqual(Object.keys((render?.settings[0]?.schema as { properties: object }).properties).sort());
  expect(plain["preset"]?.label).toBe("Encoding speed");
});

test("one key can mean something else on one tool", () => {
  expect(plainSetting("ffmpeg/scene", "threshold").label).toBe("Cut sensitivity");
  expect(plainSetting("hybrid/photo-or-generate", "threshold").label).toBe("How close a match must be");
});

test("a key nobody labelled is still words, never the key", () => {
  expect(plainSetting("x/y", "maxTakeLength").label).toBe("Max take length");
});
