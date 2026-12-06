import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { paramsHashFor } from "@pipeline/resolve.ts";

/**
 * A provider's identity is everything that decides its output.
 *
 * `paramsHash` covered the profile's params block and nothing else, which was true
 * while behaviour lived entirely in code — a code change bumps `meta.version`. It
 * stopped being true the moment an instruction moved into `agents/<id>/AGENT.md`:
 * editing the narrator's voice would change every script this project writes, and
 * `artifactId` would not notice, so a run after the edit would happily reuse
 * narration produced by the wording that no longer exists.
 *
 * This repo has already shipped that bug once. `hybrid/photo-or-generate` changed
 * which image a beat got, the version was left at 1.0.0, and the duplicate face
 * survived the fix that removed it. `identity()` is the general form of the lesson.
 */
const stub = (over: Record<string, unknown> = {}) => defineProvider<"script", { x: string }>({
  meta: {
    id: "test/identity", stage: "script", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 1, version: "1.0.0",
  },
  params: z.strictObject({ x: z.string().default("") }),
  async isAvailable() { return { ok: true }; },
  // eslint-disable-next-line require-yield
  async *run() { return; },
  ...over,
});

const hashOf = (provider: unknown, raw: unknown): string =>
  paramsHashFor(provider as never, raw);

describe("a provider without identity()", () => {
  test("hashes its params exactly as before, so nothing is invalidated by the feature", () => {
    const a = hashOf(stub(), { x: "one" });
    const b = hashOf(stub(), { x: "one" });
    expect(a).toBe(b);
  });

  test("still notices a params change", () => {
    expect(hashOf(stub(), { x: "one" })).not.toBe(hashOf(stub(), { x: "two" }));
  });
});

describe("a provider with identity()", () => {
  test("folds it in, so a pack edit changes the hash", () => {
    const before = hashOf(stub({ identity: () => ({ pack: "aaa" }) }), { x: "one" });
    const after = hashOf(stub({ identity: () => ({ pack: "bbb" }) }), { x: "one" });
    expect(before).not.toBe(after);
  });

  test("and is not the same as having no identity at all", () => {
    // Otherwise a provider that gains identity() would silently keep reusing
    // artifacts made before anyone was watching its prompt.
    expect(hashOf(stub(), { x: "one" }))
      .not.toBe(hashOf(stub({ identity: () => ({ pack: "aaa" }) }), { x: "one" }));
  });

  test("sees the parsed params, so it can hash only what it actually used", () => {
    let seen: unknown;
    hashOf(stub({ identity: (p: unknown) => { seen = p; return { pack: "a" }; } }), { x: "one" });
    expect(seen).toEqual({ x: "one" });
  });

  test("params still matter when identity is present", () => {
    const id = { identity: () => ({ pack: "aaa" }) };
    expect(hashOf(stub(id), { x: "one" })).not.toBe(hashOf(stub(id), { x: "two" }));
  });
});
