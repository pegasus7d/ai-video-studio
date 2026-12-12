import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { GESTURES } from "@core/timeline-character.ts";

/**
 * A character's rig, from `characters/<id>/rig.yaml` (plan 07 §4.3).
 *
 * Discovered like packs, not registered. Three kinds: an SVG puppet whose parts rotate
 * about pivots, driven by poses, gestures and a mouth track; a Lottie file whose
 * acting is baked in and which only loops; and a portrait — a character sheet made
 * once per channel (`sheet.ts`) that `mlx/liveportrait` animates (ADR 0026). Loading checks the rig against its own
 * drawing, so a gesture naming a part the SVG lacks fails here, by name, and never
 * as a limb that silently stays still in a render.
 *
 * No bone math: rigid parts nested in groups are a skeleton already, and a CSS
 * `rotate` about a view-box `transform-origin` turns each about its pivot. pose-animator's skinning (§9) answers a
 * question this rig does not ask — mesh deformation — so nothing was taken from it.
 */
const angles = z.record(z.string(), z.number().min(-360).max(360));
const SvgRigFile = z.strictObject({
  kind: z.literal("svg"),
  svg: z.string().min(1),
  parts: z.record(z.string(), z.strictObject({
    pivot: z.tuple([z.number(), z.number()]),
    lag: z.number().int().min(0).max(500).default(0),
  })),
  mouth: z.array(z.string()).length(4),
  poses: z.record(z.string(), angles),
  gestures: z.record(z.string(), z.array(z.tuple([z.number().int().positive(), angles])).min(1)),
});
const LottieRigFile = z.strictObject({ kind: z.literal("lottie"), file: z.string().min(1) });
const fileSafe = z.string().regex(/^[a-z0-9][a-z0-9-]*$/u);
const PortraitRigFile = z.strictObject({
  kind: z.literal("portrait"),
  /** Generic: who the presenter is and how the front view is framed — never a topic or a brand. */
  prompt: z.string().min(1),
  seed: z.number().int().nonnegative(),
  size: z.number().int().min(512).max(1536).default(1024),
  /** Pose name -> what changes from the front view; each is an edit of `sheet/front.png`. */
  poses: z.record(fileSafe, z.string().min(1)),
});
const RigFile = z.discriminatedUnion("kind", [SvgRigFile, LottieRigFile, PortraitRigFile]);

export type SvgRig = z.infer<typeof SvgRigFile> & { id: string; markup: string; viewBox: string };
export type LottieRig = z.infer<typeof LottieRigFile> & { id: string; data: string; fr: number; ip: number; op: number };
export type PortraitRig = z.infer<typeof PortraitRigFile> & { id: string; dir: string; portraitPath: string };
export type Rig = SvgRig | LottieRig | PortraitRig;

const cache = new Map<string, Rig>();

export function loadRig(id: string, root = "characters"): Rig {
  const key = `${root}\0${id}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const dir = join(root, id);
  const yamlPath = join(dir, "rig.yaml");
  if (!existsSync(yamlPath)) throw new Error(`character ${id}: no rig.yaml in ${dir}`);
  const file = RigFile.parse(parse(readFileSync(yamlPath, "utf8")));
  const rig = file.kind === "svg" ? svgRig(id, dir, file)
    : file.kind === "lottie" ? lottieRig(id, dir, file)
    : { ...file, id, dir, portraitPath: join(dir, "sheet", "front.png") };
  cache.set(key, rig);
  return rig;
}

function svgRig(id: string, dir: string, file: z.infer<typeof SvgRigFile>): SvgRig {
  const svg = readFileSync(join(dir, file.svg), "utf8");
  const problems: string[] = [];
  const has = (part: string) => svg.includes(`id="${part}"`);
  for (const part of [...Object.keys(file.parts), ...file.mouth]) if (!has(part)) problems.push(`${file.svg} has no id="${part}"`);
  const moved = [...Object.values(file.poses), ...Object.values(file.gestures).flatMap((keys) => keys.map(([, a]) => a))];
  for (const part of new Set(moved.flatMap((a) => Object.keys(a)))) {
    if (file.parts[part] === undefined) problems.push(`a pose or gesture moves "${part}", which is not a part`);
  }
  for (const g of GESTURES) if (file.gestures[g] === undefined) problems.push(`no gesture "${g}"`);
  for (const [g, keys] of Object.entries(file.gestures)) {
    if (keys.some(([t], i) => i > 0 && t <= keys[i - 1]![0])) problems.push(`gesture "${g}" keys are not in time order`);
  }
  if (file.poses["idle"] === undefined) problems.push(`no pose "idle"`);
  const viewBox = /viewBox="([^"]+)"/u.exec(svg)?.[1];
  if (viewBox === undefined) problems.push(`${file.svg} has no viewBox`);
  if (/<script|\bon\w+=|href=["']?(https?:|\/\/)/iu.test(svg)) problems.push(`${file.svg} has a script, a handler or a network reference`);
  if (problems.length > 0) throw new Error(`character ${id}: ${problems.join("; ")}`);
  const markup = svg.replace(/<\?xml[^>]*>|<!--[\s\S]*?-->/gu, "").replace(/^\s*<svg[^>]*>|<\/svg>\s*$/gu, "").trim();
  return { ...file, id, markup, viewBox: viewBox! };
}

function lottieRig(id: string, dir: string, file: z.infer<typeof LottieRigFile>): LottieRig {
  const data = readFileSync(join(dir, file.file), "utf8");
  const head = z.object({ fr: z.number().positive(), ip: z.number(), op: z.number() }).parse(JSON.parse(data));
  if (head.op <= head.ip) throw new Error(`character ${id}: ${file.file} has no frames`);
  return { ...file, id, data, ...head };
}
