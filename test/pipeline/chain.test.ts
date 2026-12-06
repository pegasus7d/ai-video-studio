import { describe, expect, test } from "bun:test";
import { Profile } from "@core/config/profile.schema.ts";
import { chainFor } from "@core/config/load.ts";
import { resolveChain } from "@pipeline/resolve.ts";
import { stageFor } from "@core/registry.ts";
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

const profile = (route: Record<string, string[]>) =>
  Profile.parse({ id: "t", route, providers: {} });

const stage = (kind: string): Stage<StageKind> => {
  const s = stageFor(kind);
  if (s === undefined) throw new Error(`no stage ${kind}`);
  return s;
};

describe("chainFor", () => {
  test("returns the chain in profile order", () => {
    expect(chainFor(profile({ tts: ["mlx/kokoro", "mock/tts"] }), "tts"))
      .toEqual(["mlx/kokoro", "mock/tts"]);
  });

  test("an unrouted stage has an empty chain", () => {
    expect(chainFor(profile({}), "tts")).toEqual([]);
  });
});

describe("resolveChain", () => {
  test("resolves every provider in the chain, in order", () => {
    const chain = resolveChain(stage("tts"), profile({ tts: ["mlx/kokoro", "mock/tts"] }));
    expect(chain.map((r) => r.id)).toEqual(["mlx/kokoro", "mock/tts"]);
  });

  test("`none` TERMINATES the chain rather than being skipped (ADR 0014)", () => {
    // "try kokoro, otherwise ship without" — not "try kokoro, then try mock".
    const chain = resolveChain(stage("tts"), profile({ tts: ["mlx/kokoro", "none", "mock/tts"] }));
    expect(chain.map((r) => r.id)).toEqual(["mlx/kokoro"]);
  });

  test("a chain that is only `none` resolves to nothing, so the stage is skipped", () => {
    expect(resolveChain(stage("tts"), profile({ tts: ["none"] }))).toHaveLength(0);
  });

  test("an unrouted stage resolves to nothing", () => {
    expect(resolveChain(stage("tts"), profile({}))).toHaveLength(0);
  });

  test("names the stage and the id when a profile routes somewhere unregistered", () => {
    expect(() => resolveChain(stage("tts"), profile({ tts: ["nope/missing"] })))
      .toThrow(/routes tts to nope\/missing/);
  });

  test("rejects a provider that belongs to a different stage", () => {
    expect(() => resolveChain(stage("tts"), profile({ tts: ["mock/image"] })))
      .toThrow(/not a registered tts provider/);
  });

  test("a pure stage resolves to exactly one runner and ignores routing", () => {
    const chain = resolveChain(stage("compose"), profile({}));
    expect(chain.map((r) => r.id)).toEqual(["pure:compose"]);
  });

  test("each runner carries the meta the Governor leases on", () => {
    const [first] = resolveChain(stage("image"), profile({ image: ["mlx/flux2-klein"] }));
    expect(first?.meta.heavy).toBe(true);
    expect(first?.meta.ramGB).toBeGreaterThan(0);
  });
});
