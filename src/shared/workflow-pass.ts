import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Medium } from "@core/medium.ts";
import { slotsOf, type WorkflowSlots } from "@shared/comfy-import.ts";

/** Whether a ComfyUI workflow is a pass (ADR 0049): takes a clip, a picture or a sound and gives the same back. Apart from the ops, so a tool can ask. */
const ORDER: ReadonlyArray<Medium> = ["clip", "picture", "sound"];

/** The medium a workflow takes and gives back, or undefined when it is not a pass. A clip pass may take pictures too (H3R-UPSCALE). */
export function passOf(slots: WorkflowSlots): Medium | undefined {
  return ORDER.find((m) => slots.inputs.some((s) => s.type === m) && slots.outputs.includes(m)
    && !(m === "picture" && slots.outputs.includes("clip")));
}

const cache = new Map<string, Medium | undefined>();
/** `passOf` for a file, read once: a recipe's wires are checked many times a change. */
export function passOfFile(path: string): Medium | undefined {
  const file = resolve(path);
  if (!cache.has(file)) {
    try { cache.set(file, existsSync(file) ? passOf(slotsOf(JSON.parse(readFileSync(file, "utf8")) as unknown)) : undefined); } catch { cache.set(file, undefined); }
  }
  return cache.get(file);
}

