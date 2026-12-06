import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { PROVIDERS, STAGES } from "@generated/registry.ts";
import { assertRegistryIsSound, providersFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/**
 * ADR 0003: the barrel is generated precisely so that "added a file, forgot to register"
 * is a CI failure instead of a silent absence. Until `gen:registry` exists the barrel is
 * hand-written, which makes this test the only thing standing between a new provider and
 * being quietly unreachable.
 */
async function filesUnder(pattern: string): Promise<string[]> {
  const found: string[] = [];
  for await (const file of new Glob(pattern).scan(".")) found.push(file);
  return found.sort();
}

describe("registry sync", () => {
  test("every provider file on disk is in the barrel", async () => {
    const onDisk = (await filesUnder("src/providers/*/*.ts"))
      .map((f) => f.replace(/^src\/providers\//u, "").replace(/\.ts$/u, ""));

    // `<stage>/<file>` maps to the id the provider declares; compare the set, not names,
    // because `mlx-kokoro.ts` legitimately declares the id `mlx/kokoro`.
    const registered = PROVIDERS.map((p) => p.meta.id).sort();
    expect(onDisk.length).toBe(registered.length);
  });

  test("each registered provider declares the stage its directory implies", async () => {
    const byPath = new Map<string, string>();
    for (const file of await filesUnder("src/providers/*/*.ts")) {
      const stage = file.split("/")[2];
      const text = await Bun.file(file).text();
      const id = /id:\s*"([^"]+)"/u.exec(text)?.[1];
      if (stage !== undefined && id !== undefined) byPath.set(id, stage);
    }
    for (const provider of PROVIDERS) {
      expect(byPath.get(provider.meta.id)).toBe(provider.meta.stage);
    }
  });

  test("every stage file on disk is in the barrel", async () => {
    const onDisk = (await filesUnder("src/stages/*/stage.ts"))
      .map((f) => f.split("/")[2])
      .filter((s): s is string => s !== undefined)
      .sort();
    expect(STAGES.map((s) => s.kind as string).sort()).toEqual(onDisk);
  });

  test("ids and stage kinds are unique", () => {
    expect(() => assertRegistryIsSound()).not.toThrow();
  });

  test("every provider's stage has a registered stage to plug into", () => {
    const kinds = new Set(STAGES.map((s) => s.kind as string));
    for (const provider of PROVIDERS) expect(kinds.has(provider.meta.stage)).toBe(true);
  });

  test("every non-pure stage has at least one provider", () => {
    for (const stage of STAGES) {
      if (stage.pure === true) continue;
      expect(providersFor(stage.kind as StageKind).length).toBeGreaterThan(0);
    }
  });

  test("provider ids match the documented <backend>/<model> shape", () => {
    for (const p of PROVIDERS) {
      expect(p.meta.id).toMatch(/^[a-z0-9]+(?:\/[a-z0-9][a-z0-9.-]*)?$/);
    }
  });
});
