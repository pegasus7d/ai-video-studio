import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { RecipeOp } from "@core/recipe.ts";
import { slotsOf, type WorkflowSlots } from "@shared/comfy-import.ts";
import { passOf } from "@shared/workflow-pass.ts";

/**
 * What a dropped-in ComfyUI workflow becomes in a recipe (ADR 0049), by its slots: one that takes
 * a clip, a picture or a sound and gives the same back is a free `workflow` node; one that takes
 * pictures and makes a clip is another Video node. Whether it fits where it was put is the recipe's check.
 */
const a = (m: string): string => `a ${m}`;

/** The op that puts this workflow after a node, or in words why it cannot be a step. */
export function opForWorkflow(path: string, after: string): RecipeOp | string {
  if (!existsSync(resolve(path))) return `${path} is not there`;
  const text = readFileSync(resolve(path), "utf8");
  let slots: WorkflowSlots;
  try { slots = slotsOf(JSON.parse(text) as unknown); } catch (err) { return err instanceof Error ? err.message : String(err); }
  const name = basename(path).replace(/\.json$/iu, "").replace(/[-_]+/gu, " ").slice(0, 40);
  // One written for the studio holds `{{clip}}` or `{{image}}` where the shot goes, and is run by the tool that fills those.
  if (text.includes("{{clip}}")) return { op: "add-node", kind: "finish", after, tools: ["comfy/finish"], settings: { upscale: path, look: false }, name };
  if (text.includes("{{image}}") && slots.outputs.includes("clip")) return { op: "add-node", kind: "video", after, tools: ["comfy/workflow"], settings: { workflow: path }, name };
  if (passOf(slots) !== undefined) return { op: "add-node", kind: "workflow", after, tools: ["comfy/pass"], settings: { workflow: path }, name };
  const takes = [...new Set(slots.inputs.map((s) => s.type))];
  if (takes.length > 0 && takes.every((t) => t === "picture") && slots.outputs.includes("clip")) {
    return { op: "add-node", kind: "video", after, tools: ["comfy/workflow"], settings: { workflow: path }, name };
  }
  const makes = slots.outputs.map(a).join(" and ") || "nothing it saves";
  return takes.length === 0 ? `this workflow takes nothing from the film and makes ${makes}, so it cannot be a step`
    : `this workflow turns ${takes.map(a).join(" and ")} into ${makes}, and no step reads that yet`;
}

/** A workflow file by the words in its name ("upscale", "post api"): the dropped-in ones first, then the studio's own. */
export function findWorkflow(name: string, dirs: ReadonlyArray<string> = ["workflows/comfy/imported", "workflows/comfy"]): string | undefined {
  const words = name.toLowerCase().split(/[\s_-]+/u).filter((w) => w !== "");
  for (const dir of dirs) {
    const hit = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(".json")).sort()
      .find((f) => words.every((w) => f.toLowerCase().includes(w)));
    if (hit !== undefined) return join(dir, hit);
  }
  return undefined;
}
