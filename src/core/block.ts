import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";

/**
 * A block: a parameterised composition a person writes and a model fills (ADR 0022).
 *
 * `compositions/blocks/<id>/block.yaml` is the manifest — the ONLY thing a model sees
 * of a block: typed variables with a role, a range and a default; named sync points;
 * how long it may run; which canvases it is drawn for. `block.html` is a `<template>`
 * plus a `mount(tl, host, p, at, dur, s)` that adds tweens to the paused timeline it
 * is handed (plan 04 §5.3). Discovered from the directory like packs, not registered:
 * `bun run blocks:check` is the gate that makes that safe.
 *
 * The shapes follow HyperFrames' registry items and OpenMotion's parameter specs
 * (both Apache-2.0; read, not depended on), cut to what a 7B can fill by name.
 */
const Role = z.enum(["content", "style", "layout"]);

export const BlockVariable = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), role: Role, maxLength: z.number().int().positive(), default: z.string() }),
  z.strictObject({ type: z.literal("number"), role: Role, min: z.number(), max: z.number(), default: z.number() }),
  z.strictObject({ type: z.literal("color"), role: Role, default: z.string().regex(/^#[0-9a-f]{6}$/iu) }),
  z.strictObject({ type: z.literal("boolean"), role: Role, default: z.boolean() }),
  z.strictObject({ type: z.literal("enum"), role: Role, options: z.array(z.string()).min(1), default: z.string() }),
]).superRefine((v, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: "custom", message });
  if (v.type === "number" && (v.min > v.max || v.default < v.min || v.default > v.max)) bad("default outside min..max");
  if (v.type === "text" && v.default.length > v.maxLength) bad("default longer than maxLength");
  if (v.type === "enum" && !v.options.includes(v.default)) bad("default is not one of the options");
});

export const Aspect = z.enum(["16:9", "9:16", "1:1"]);

export const BlockManifest = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/u),
  title: z.string().min(1),
  description: z.string().min(1),
  tags: z.array(z.string()).default([]),
  canvas: z.union([z.literal("any"), z.array(Aspect).min(1)]),
  /** Seconds. */
  duration: z.strictObject({ min: z.number().positive(), max: z.number().positive() })
    .refine((d) => d.min <= d.max, "duration min is above max"),
  /** Named cues, default ms from the block's start; a Timeline may move them (`BlockElement.sync`). */
  syncPoints: z.record(z.string().regex(/^\w+$/u), z.number().int().nonnegative()).default({}),
  variables: z.record(z.string().regex(/^[a-zA-Z_]\w*$/u), BlockVariable),
  /**
   * What a reactive block reads from the footage under it (plan 07 §4.7, ADR 0025): a slot
   * name to the measured thing it follows and in what shape. Compose resolves each to an
   * analysis asset in `BlockElement.tracks`; an `effect` naming a clip without that track
   * is refused. `camera` as `lock` (S14) keeps the block in the scene as the camera moves;
   * a clip without a camera path draws it in screen space and `track_unresolved` says so,
   * so it is never refused for one. ponytail: hand points as a path only; `face`,
   * `palms.gap` and the `peak`/`away`/`gap` shapes when a block needs them.
   */
  follows: z.record(z.string().regex(/^\w+$/u), z.strictObject({
    of: z.enum(["hand.index", "hand.L.index", "hand.R.index", "camera"]),
    as: z.enum(["path", "lock"]),
  }).refine((f) => (f.of === "camera") === (f.as === "lock"), "the camera is followed `as: lock`, a hand `as: path`")).default({}),
  /** A pure function in `src/shared/bake/<name>.ts` run before the page exists; the block draws frame n of it. */
  bake: z.enum(["particles"]).optional(),
  /** Drawn either side of the person: its `behind` half under the clip's matte, its `front` half over it. */
  sandwich: z.boolean().default(false),
  /** Where it was ported from and what changed, when it was (licence text in compositions/blocks/LICENSE.hyperframes). */
  origin: z.string().optional(),
});

export type BlockVariable = z.infer<typeof BlockVariable>;
export type BlockManifest = z.infer<typeof BlockManifest>;
export interface Block { readonly manifest: BlockManifest; readonly html: string }

export const BLOCKS_DIR = "compositions/blocks";

export function loadBlock(root: string, id: string): Block {
  const manifest = BlockManifest.parse(parse(readFileSync(join(root, id, "block.yaml"), "utf8")));
  if (manifest.id !== id) throw new Error(`block ${id}: declares id "${manifest.id}"; the folder name is the id`);
  return { manifest, html: readFileSync(join(root, id, "block.html"), "utf8") };
}

/** Every block folder under `root`, by id. Throws on the first that does not load; `blocks:check` says which. */
export function loadBlocks(root = BLOCKS_DIR): ReadonlyMap<string, Block> {
  return new Map(blockIds(root).map((id) => [id, loadBlock(root, id)]));
}

export function blockIds(root = BLOCKS_DIR): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory()).sort();
}

/**
 * Of every file the named blocks are drawn from. A render's key carries it when the
 * film draws a block, so fixing a block re-renders the films that use it — a provider
 * version cannot know which block changed.
 */
export function blockFilesHash(ids: ReadonlyArray<string>, root = BLOCKS_DIR,
  bakeSource = (name: string) => readFileSync(join("src", "shared", "bake", `${name}.ts`), "utf8")): string {
  return hashBytes([...new Set(ids)].sort().flatMap((id) => {
    const files = ["block.yaml", "block.html"].map((f) => `${id}/${f}\u0000${readFileSync(join(root, id, f), "utf8")}`);
    // A bake is half of what the block draws, so its code keys the render too.
    const bake = loadBlock(root, id).manifest.bake;
    return bake === undefined ? files : [...files, `bake/${bake}\u0000${bakeSource(bake)}`];
  }).join("\u0000"));
}

/** The analyses an effect with this block needs on its clip (plan 07 §4.7). */
export function tracksNeeded(m: BlockManifest): Array<"landmarks" | "matte"> {
  return [...(Object.values(m.follows).some((f) => f.of !== "camera") ? ["landmarks" as const] : []), ...(m.sandwich ? ["matte" as const] : [])];
}

/** The canvas as a block names it; anything else is "other" and only an `any` block fits. */
export function aspectOf(c: { width: number; height: number }): string {
  const r = c.width / c.height;
  return Math.abs(r - 16 / 9) < 0.02 ? "16:9" : Math.abs(r - 9 / 16) < 0.02 ? "9:16" : Math.abs(r - 1) < 0.02 ? "1:1" : "other";
}

export const fitsCanvas = (m: BlockManifest, c: { width: number; height: number }): boolean =>
  m.canvas === "any" || (m.canvas as string[]).includes(aspectOf(c));

/** Why a value is not one this variable may take, or undefined. */
export function badParam(v: BlockVariable, value: unknown): string | undefined {
  switch (v.type) {
    case "text": return typeof value === "string" && value.length > 0 && value.length <= v.maxLength ? undefined : `text of 1..${v.maxLength} characters`;
    case "number": return typeof value === "number" && value >= v.min && value <= v.max ? undefined : `a number in ${v.min}..${v.max}`;
    case "color": return typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value) ? undefined : "a colour like #ff5a36";
    case "boolean": return typeof value === "boolean" ? undefined : "true or false";
    case "enum": return typeof value === "string" && v.options.includes(value) ? undefined : `one of ${v.options.join(", ")}`;
  }
}
