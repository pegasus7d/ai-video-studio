import { describe, expect, test } from "bun:test";
import { totalmem } from "node:os";
import { Governor } from "@core/governor.ts";
import type { ProviderMeta } from "@core/provider.ts";

const meta = (over: Partial<ProviderMeta> = {}): ProviderMeta => ({
  id: "x/y", stage: "image", backend: "mlx",
  ramGB: 1, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0", ...over,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Governor", () => {
  test("runs a lease and returns its value", async () => {
    expect(await new Governor().lease(meta(), async () => 42)).toBe(42);
  });

  test("serialises heavy providers — two resident models is the one thing 16 GB forbids", async () => {
    const gov = new Governor();
    const order: string[] = [];
    const heavy = (tag: string) => gov.lease(meta({ heavy: true, ramGB: 7 }), async () => {
      order.push(`${tag}:start`);
      await sleep(30);
      order.push(`${tag}:end`);
    });
    await Promise.all([heavy("a"), heavy("b")]);
    // Interleaving would read a:start, b:start, ... — the ends must bracket the starts.
    expect(order).toEqual(["a:start", "a:end", "b:start", "b:end"]);
  });

  test("light providers are not serialised against each other", async () => {
    const gov = new Governor();
    const order: string[] = [];
    const light = (tag: string) => gov.lease(meta({ heavy: false, ramGB: 0 }), async () => {
      order.push(`${tag}:start`);
      await sleep(20);
      order.push(`${tag}:end`);
    });
    await Promise.all([light("a"), light("b")]);
    expect(order.slice(0, 2).sort()).toEqual(["a:start", "b:start"]);
  });

  test("releases the lease when the body throws, or one failure deadlocks the run", async () => {
    const gov = new Governor();
    await expect(gov.lease(meta({ heavy: true }), async () => {
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect(await gov.lease(meta({ heavy: true }), async () => "after")).toBe("after");
  });

  test("calls load before the body and unload after", async () => {
    const calls: string[] = [];
    await new Governor().lease(meta({ heavy: true }), async () => calls.push("body"), {
      load: async () => { calls.push("load"); },
      unload: async () => { calls.push("unload"); },
    });
    expect(calls).toEqual(["load", "body", "unload"]);
  });

  test("unloads even when the body throws — a resident model must not outlive its lease", async () => {
    const calls: string[] = [];
    await new Governor()
      .lease(meta({ heavy: true }), async () => { throw new Error("x"); }, {
        load: async () => { calls.push("load"); },
        unload: async () => { calls.push("unload"); },
      })
      .catch(() => {});
    expect(calls).toEqual(["load", "unload"]);
  });

  test("refuses a provider that cannot fit the budget at all", async () => {
    const gov = new Governor({ totalGB: 16, reserveGB: 5 });
    await expect(gov.lease(meta({ heavy: true, ramGB: 12 }), async () => 1))
      .rejects.toThrow(/does not fit/);
  });

  test("reports what is resident, for a failure message worth reading", async () => {
    const gov = new Governor();
    let seen: string[] = [];
    await gov.lease(meta({ id: "mlx/flux2-klein", heavy: true }), async () => {
      seen = gov.resident();
    });
    expect(seen).toEqual(["mlx/flux2-klein"]);
    expect(gov.resident()).toEqual([]);
  });
});

test("with no size given, the budget is this machine's memory less the reserve", () => {
  expect(new Governor().budgetGB).toBe(Math.round(totalmem() / 1024 ** 3) - 5);
});
