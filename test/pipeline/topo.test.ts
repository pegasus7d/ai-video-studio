import { describe, expect, test } from "bun:test";
import { topoSort } from "@pipeline/topo.ts";
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

const stage = (kind: string, upstream: string[]) =>
  ({ kind, upstream } as unknown as Stage<StageKind>);

const kinds = (s: ReadonlyArray<Stage<StageKind>>) => s.map((x) => x.kind as string);

describe("topoSort", () => {
  test("puts every stage after its upstream", () => {
    const order = kinds(topoSort([
      stage("render", ["compose"]),
      stage("compose", ["beats", "tts"]),
      stage("tts", ["beats"]),
      stage("beats", ["script"]),
      stage("script", []),
    ]));
    expect(order.indexOf("script")).toBeLessThan(order.indexOf("beats"));
    expect(order.indexOf("beats")).toBeLessThan(order.indexOf("tts"));
    expect(order.indexOf("tts")).toBeLessThan(order.indexOf("compose"));
    expect(order.indexOf("compose")).toBeLessThan(order.indexOf("render"));
  });

  test("ignores an unregistered upstream rather than failing — `none` is a legal terminal", () => {
    expect(kinds(topoSort([stage("compose", ["video"]), stage("script", [])])).sort())
      .toEqual(["compose", "script"]);
  });

  test("names the cycle instead of hanging", () => {
    expect(() => topoSort([stage("a", ["b"]), stage("b", ["a"])])).toThrow(/cycle/);
  });

  test("emits each stage exactly once on a diamond", () => {
    const order = kinds(topoSort([
      stage("d", ["b", "c"]), stage("b", ["a"]), stage("c", ["a"]), stage("a", []),
    ]));
    expect(order).toHaveLength(4);
    expect(new Set(order).size).toBe(4);
    expect(order.at(-1)).toBe("d");
  });
});
