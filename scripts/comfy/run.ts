#!/usr/bin/env bun
/**
 * One workflow through ComfyUI, by hand: the Mac's (started for it and stopped after) or AVS_COMFY_URL's.
 *   bun scripts/comfy/run.ts <workflow.json> <out-dir> name=value ... name=@file ...
 * `@` sends a file, or reads the text of a .txt. A number is sent as a number.
 * A workflow with no `{{slots}}` is run as it is: a name is then one of its own slots, which `--slots` lists.
 */
import { readFileSync } from "node:fs";
import { openComfy } from "../../src/shared/comfy.ts";
import { slotsOf } from "../../src/shared/comfy-import.ts";

const [workflow, outDir, ...pairs] = process.argv.slice(2);
// `run.ts <workflow.json> --slots`: what a workflow dropped in as it is takes and makes (ADR 0045). No server is asked.
if (outDir === "--slots" && workflow !== undefined) { console.log(JSON.stringify(slotsOf(JSON.parse(readFileSync(workflow, "utf8"))), null, 2)); process.exit(0); }
if (workflow === undefined || outDir === undefined) throw new Error("run.ts <workflow.json> <out-dir> name=value ... name=@file ...");
const files: Record<string, string> = {};
const values: Record<string, string | number> = {};
for (const p of pairs) {
  const [name, v] = [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)];
  if (!v.startsWith("@")) values[name] = v !== "" && Number.isFinite(Number(v)) ? Number(v) : v;
  else if (v.endsWith(".txt")) values[name] = readFileSync(v.slice(1), "utf8").trim();
  else files[name] = v.slice(1);
}
const signal = new AbortController().signal;
const t0 = performance.now();
const comfy = await openComfy({ signal, report: (m) => console.log(m) });
try {
  const t1 = performance.now();
  const paths = await comfy.run({ graph: JSON.parse(readFileSync(workflow, "utf8")), files, values, outDir, signal });
  console.log(JSON.stringify({ paths, startSeconds: Math.round((t1 - t0) / 1000), seconds: Math.round((performance.now() - t1) / 1000) }));
} finally {
  await comfy.close();
}
