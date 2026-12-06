import { describe, expect, test } from "bun:test";
import { pipelineDiagram } from "@scripts/diagram.ts";
import { allStages, providersFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/**
 * The architecture diagram, generated.
 *
 * Three docs in this repo drifted from reality in a single evening: the build order
 * listed finished work as owed, AGENTS.md omitted two whole directories, and
 * 01-architecture described a renderer swap that never happened and a boundary rule
 * that does not exist. A hand-drawn picture would rot faster than prose, because
 * nobody re-reads a picture to check it.
 *
 * So these tests assert the diagram is DERIVED — that it says what the registry
 * says — rather than matching a string someone typed. A test pinning exact Mermaid
 * would rot in exactly the way the diagram is supposed to not.
 */
const diagram = pipelineDiagram();

describe("it is Mermaid", () => {
  test("declares a left-to-right flowchart", () => {
    expect(diagram.split("\n")[0]).toBe("flowchart LR");
  });
});

describe("it reflects the registry, not a drawing", () => {
  test("every registered stage appears", () => {
    for (const stage of allStages()) expect(diagram).toContain(stage.kind);
  });

  test("the stage count matches exactly — no invented node, none missed", () => {
    const nodes = diagram.match(/^ {2}[a-z]+\[/gmu) ?? [];
    expect(nodes).toHaveLength(allStages().length);
  });

  test("every provider of every stage is named", () => {
    for (const stage of allStages()) {
      for (const p of providersFor(stage.kind as StageKind)) {
        expect(diagram).toContain(p.meta.id);
      }
    }
  });

  test("a heavy provider is marked, because that is the binding constraint", () => {
    const heavy = allStages()
      .flatMap((s) => [...providersFor(s.kind as StageKind)])
      .filter((p) => p.meta.heavy);
    expect(heavy.length).toBeGreaterThan(0);
    for (const p of heavy) {
      const line = diagram.split("\n").find((l) => l.includes(p.meta.id)) ?? "";
      expect(line).toContain("heavy");
    }
  });
});

describe("edges come from each stage's declared upstream", () => {
  test("compose depends on beats, tts, stt and image", () => {
    for (const from of ["beats", "tts", "stt", "image"]) {
      expect(diagram).toContain(`${from} --> compose`);
    }
  });

  test("an edge exists for every upstream declaration, and no others", () => {
    const declared = allStages().flatMap((s) =>
      (s.upstream ?? []).map((u) => `${u} --> ${s.kind}`));
    const drawn = (diagram.match(/^ {2}\w+ --> \w+$/gmu) ?? []).map((l) => l.trim());
    expect(new Set(drawn)).toEqual(new Set(declared));
  });
});

describe("it is stable", () => {
  test("generating twice gives the same bytes, or --check would thrash", () => {
    expect(pipelineDiagram()).toBe(diagram);
  });

  test("no Mermaid-breaking characters leak from provider ids", () => {
    // Provider ids contain a slash, which Mermaid treats literally inside quotes
    // but not outside them.
    for (const line of diagram.split("\n")) {
      if (line.includes("/")) expect(line).toMatch(/"/u);
    }
  });
});
