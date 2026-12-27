import { describe, expect, test } from "bun:test";
import { Governor } from "@core/governor.ts";
import type { ProviderMeta } from "@core/provider.ts";

/** The brain takes about 19 s to load, so script, beats and the rest share one load; a different model never meets it. */
const meta = (heavy = true): ProviderMeta => ({
  id: "x/y", stage: "beats", backend: "ollama", ramGB: 1, heavy, costPerUnit: 0, quality: 0.5, version: "1.0.0",
});
const setup = () => {
  const calls: string[] = [];
  const gov = new Governor();
  const lease = (tag: string, holds?: string, heavy = true) => gov.lease(meta(heavy), async () => { calls.push(tag); }, {
    unload: async () => { calls.push(`unload ${tag}`); }, ...(holds === undefined ? {} : { holds }),
  });
  return { calls, gov, lease };
};

describe("a model two leases in a row share", () => {
  test("is not unloaded between them, and is once the run settles", async () => {
    const { calls, gov, lease } = setup();
    await lease("script", "brain");
    await lease("beats", "brain");
    expect(calls).toEqual(["script", "beats"]);
    await gov.settle();
    await gov.settle();
    expect(calls).toEqual(["script", "beats", "unload beats"]);
  });

  test("is gone before any other lease begins, heavy or light", async () => {
    for (const heavy of [true, false]) {
      const { calls, lease } = setup();
      await lease("script", "brain");
      await lease("next", undefined, heavy);
      expect(calls).toEqual(["script", "unload script", "next", "unload next"]);
    }
  });

  test("another held model is another model", async () => {
    const { calls, lease } = setup();
    await lease("script", "brain");
    await lease("judge", "eyes");
    expect(calls).toEqual(["script", "unload script", "judge"]);
  });

  test("a failed body still leaves it to be unloaded", async () => {
    const { calls, gov } = setup();
    await gov.lease(meta(), async () => { throw new Error("x"); }, { holds: "brain", unload: async () => { calls.push("unload"); } }).catch(() => undefined);
    await gov.settle();
    expect(calls).toEqual(["unload"]);
  });
});
