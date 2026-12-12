import { describe, expect, test } from "bun:test";
import { Availability, ProviderMeta } from "@core/provider.ts";
import { allStages, providersFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";
import type { RunContext } from "@core/run-context.ts";

/**
 * One suite every provider must pass, now and in future. It exercises only the surface
 * that is safe without weights — meta, params, isAvailable, and the empty batch — so it
 * runs in CI on a bare machine. Behaviour with real input belongs in each provider's own
 * test; this is the floor nobody may fall through.
 */
const ALL = allStages().flatMap((s) => providersFor(s.kind as StageKind));

const ctx = {
  runId: "contract", projectId: "contract", formatId: "demo",
  workDir: "/tmp/avs-contract", artifactsDir: "/tmp/avs-contract",
  artifactPath: () => "/tmp/avs-contract/x",
  seed: 0, signal: new AbortController().signal,
  request: { topic: "t", targetMinutes: 1, sources: "", language: "en", edits: { shots: {}, captions: {} }, animate: "hero", canvas: { width: 16, height: 16, fps: 1 }, fixtureDir: "" },
  providersFor, paramsFor: () => ({}), report: () => {}, recordLlm: () => {},
} satisfies RunContext;

test("the registry is not empty, or this suite proves nothing", () => {
  expect(ALL.length).toBeGreaterThan(0);
});

describe.each(ALL.map((p) => [p.meta.id, p] as const))("provider %s", (_id, provider) => {
  test("meta satisfies the ProviderMeta schema", () => {
    expect(() => ProviderMeta.parse(provider.meta)).not.toThrow();
  });

  test("params parse an empty block — a profile may omit it entirely", () => {
    expect(() => provider.params.parse({})).not.toThrow();
  });

  test("params reject an unknown key, so a typo in a profile is caught", () => {
    expect(() => provider.params.parse({ definitelyNotAParam: 1 })).toThrow();
  });

  test("isAvailable resolves to a well-formed Availability", async () => {
    const result = await provider.isAvailable();
    expect(() => Availability.parse(result)).not.toThrow();
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
  });

  test("an empty batch yields nothing and must not load the model", async () => {
    const out = [];
    for await (const r of provider.run([], provider.params.parse({}), ctx)) out.push(r);
    expect(out).toEqual([]);
  });

  test("a heavy provider declares the memory it needs", () => {
    if (provider.meta.heavy) expect(provider.meta.ramGB).toBeGreaterThan(0);
  });

  test("a local provider costs nothing per unit", () => {
    if (provider.meta.backend !== "none") expect(provider.meta.costPerUnit).toBe(0);
  });

  test("declared weights are non-empty repo ids", () => {
    const repos = provider.weights?.(provider.params.parse({}));
    if (repos === undefined) return;
    expect(repos.length).toBeGreaterThan(0);
    for (const repo of repos) expect(repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });

  test("version is set, since it participates in the content address", () => {
    expect(provider.meta.version).not.toBe("");
  });
});
