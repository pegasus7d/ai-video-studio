import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

/** What a workflow loads has to be what fetch.sh brings, and its nodes the version it was saved with: nothing else here would notice before a paid GPU does. */
type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
const read = (f: string) => readFileSync(f, "utf8");
const graph = (name: string) => JSON.parse(read(`workflows/comfy/${name}.json`)) as Graph;
const fetched = (set: string) => new RegExp(`\\n  ${set}\\)[^]*?;;`, "u").exec(read("scripts/comfy/fetch.sh"))?.[0] ?? "";

test.each([["seedvr2-x2", "seedvr2"], ["h3-shot", "h3-shot"], ["relayvsr-x2", "relayvsr"], ["h3r-upscale", "h3"]])("%s loads only weights that `fetch %s` brings", (workflow, set) => {
  const weights = Object.values(graph(workflow)).flatMap((n) => Object.values(n.inputs)).filter((v): v is string => typeof v === "string" && v.endsWith(".safetensors"));
  expect(weights.length).toBeGreaterThan(1);
  expect(weights.filter((w) => !fetched(set).includes(`/${w} `))).toEqual([]);
});
test("H3R-UPSCALE runs with the node version its author pins, whose pieces node takes three settings", () => {
  expect(read("scripts/comfy/install.sh")).toContain("Comfyui-MMH3-UltimateUpscale 6db8fa5a4e4ca0718d2ea8d08002ea899fe27721");
  const pieces = Object.values(graph("h3r-upscale")).find((n) => n.class_type === "MMH3TemporalSplitParams");
  expect(pieces?.inputs).toEqual({ chunk_length: 68, temporal_overlap: 17, anchor_strength: 0.999 });
});
test("the realism LoRA is left out of H3R-UPSCALE (ADR 0042)", () => {
  expect(JSON.stringify(graph("h3r-upscale"))).not.toContain("realism");
});
test("the copied workflows keep their authors' notice", () => {
  const notice = read("workflows/comfy/LICENSES.md");
  for (const who of ["Copyright (c) 2026 Mickmumpitz", "Copyright (c) 2023-present Comfy Org"]) expect(notice).toContain(who);
});
