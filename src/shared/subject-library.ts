import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { type Hash, hashJson } from "@core/hash.ts";

/**
 * The 3D subjects Blender may draw (ADR 0033): `models/blender/assets.yaml`, one entry per
 * animal. A model picks from it by enum and never writes a scene (ADR 0022's rule).
 */
export const CAMERAS = ["side", "three-quarter", "low"] as const;
export const PLACEMENTS = ["upper-left", "upper", "upper-right", "left", "center", "right", "lower"] as const;
export const TRAVELS = ["none", "left-to-right", "right-to-left", "rise", "fall"] as const;
/** The subject's square, as a share of the frame's width. */
export const SCALE = { min: 0.2, max: 0.8, usual: 0.5 } as const;

const Clip = z.strictObject({
  /** The action's name inside the file. */
  action: z.string().min(1),
  /** Its length in the file, at 24 fps. */
  frames: z.number().int().min(2).max(300),
  loopable: z.boolean(),
  /** It stands on something: a shadow under it, and it stays low in the frame. */
  grounded: z.boolean().default(false),
});

/** Licences a monetised film may use; anything else does not parse. */
const Licence = z.enum(["CC0-1.0", "CC-BY-4.0", "MIT", "Apache-2.0", "own"]);
const inside = (f: string) => !f.startsWith("/") && !f.split("/").includes("..");
const credited = (a: { licence: string; credit?: string | undefined }) => a.licence !== "CC-BY-4.0" || a.credit !== undefined;

/** A scanned rock, plant, bird or sky for `models/blender/world.yaml` (ADR 0038); no model is offered it. */
const Scan = z.strictObject({
  file: z.string().refine((f) => /\.(?:glb|gltf|hdr)$/iu.test(f) && inside(f), "a .glb, .gltf or .hdr inside the assets folder"),
  licence: Licence,
  source: z.url(),
  credit: z.string().min(1).optional(),
  uid: z.string().optional(),
  author: z.string().optional(),
}).refine(credited, "CC-BY needs its credit line");

const Asset = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/u).refine((s) => s !== "none", "'none' means no subject"),
  /** Under the assets folder; `builtin:bird` is the script's own test bird. */
  file: z.string().refine((f) => f === "builtin:bird" || (/\.(?:fbx|glb|gltf)$/iu.test(f) && inside(f)), "an .fbx, .glb or .gltf inside the assets folder"),
  licence: Licence,
  credit: z.string().min(1).optional(),
  source: z.url().optional(),
  scale: z.number().positive().default(1),
  yaw: z.number().default(0),
  colours: z.record(z.string(), z.string().regex(/^#[0-9a-f]{6}$/iu)).default({}),
  tags: z.array(z.string().min(1)).min(1),
  clips: z.record(z.string(), Clip).refine((c) => Object.values(c).some((x) => x.loopable), "needs a clip that loops"),
}).refine(credited, "CC-BY needs its credit line");
export type SubjectAsset = z.infer<typeof Asset>;

export const SubjectLibrary = z.strictObject({ assets: z.array(Asset).min(1), scans: z.record(z.string(), Scan).default({}) })
  .refine((l) => new Set(l.assets.map((a) => a.id)).size === l.assets.length, "two assets share an id");

/** What one shot asks for: enums and a clamped number, never a scene. */
export const SubjectPick = z.strictObject({
  asset: z.string().min(1),
  action: z.string().min(1),
  camera: z.enum(CAMERAS),
  placement: z.enum(PLACEMENTS),
  scale: z.number().min(SCALE.min).max(SCALE.max),
  travel: z.enum(TRAVELS),
});
export type SubjectPick = z.infer<typeof SubjectPick>;

/** The clips a shot may loop. */
export const loopingClips = (a: SubjectAsset): string[] => Object.keys(a.clips).filter((c) => a.clips[c]?.loopable === true);

/** A model's row as a pick, or undefined for no subject. A bad value becomes a default: it costs taste, not the shot. */
export function pickOf(raw: unknown, assets: ReadonlyArray<SubjectAsset>): SubjectPick | undefined {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const asset = assets.find((a) => a.id === r["asset"]);
  if (asset === undefined) return undefined;
  const clips = loopingClips(asset);
  const scale = typeof r["scale"] === "number" && Number.isFinite(r["scale"]) ? r["scale"] : SCALE.usual;
  return {
    asset: asset.id,
    action: clips.find((c) => c === r["action"]) ?? clips[0]!,
    camera: z.enum(CAMERAS).catch("side").parse(r["camera"]),
    placement: z.enum(PLACEMENTS).catch("center").parse(r["placement"]),
    scale: Math.min(SCALE.max, Math.max(SCALE.min, scale)),
    travel: z.enum(TRAVELS).catch("none").parse(r["travel"]),
  };
}

/** The Blender to run, or undefined: `AVS_BLENDER_BIN`, else the app in either Applications folder. */
export function blenderBin(): string | undefined {
  const set = process.env["AVS_BLENDER_BIN"];
  const at = set === undefined ? [homedir(), "/"].map((d) => join(d, "Applications/Blender.app/Contents/MacOS/Blender")) : [set];
  return at.find((p) => existsSync(p));
}

export const libraryDir = () => resolve(process.env["AVS_BLENDER_DIR"] ?? "models/blender");
/** Where a download is: under `AVS_BLENDER_ASSETS` (a worktree shares the main checkout's), else beside the library. */
export const assetFile = (file: string): string => join(resolve(process.env["AVS_BLENDER_ASSETS"] ?? libraryDir()), file);
export const assetPath = (a: SubjectAsset): string => (a.file.startsWith("builtin:") ? a.file : assetFile(a.file));

export type SubjectsReady =
  | { readonly ok: true; readonly blender: string; readonly assets: ReadonlyArray<SubjectAsset>; readonly hash: Hash }
  | { readonly ok: false; readonly reason: string };

/** Everything a 3D subject needs, or every missing piece at once with how to get it. */
export function subjectsReady(): SubjectsReady {
  const file = join(libraryDir(), "assets.yaml");
  if (!existsSync(file)) return { ok: false, reason: `no 3D subject library at ${file} (assets.yaml) — set AVS_BLENDER_DIR` };
  const read = SubjectLibrary.safeParse(parse(readFileSync(file, "utf8")));
  if (!read.success) return { ok: false, reason: `${file}: ${z.prettifyError(read.error)}` };
  const { assets } = read.data;
  const blender = blenderBin();
  const why = [
    ...(blender === undefined ? [`no Blender at ${process.env["AVS_BLENDER_BIN"] ?? "~/Applications or /Applications"} — install Blender 5.2 LTS, or set AVS_BLENDER_BIN`] : []),
    ...assets.filter((a) => !a.file.startsWith("builtin:") && !existsSync(assetPath(a)))
      .map((a) => `missing ${assetPath(a)} — download it from ${a.source ?? "its source"}, or set AVS_BLENDER_ASSETS`),
  ];
  return blender === undefined || why.length > 0 ? { ok: false, reason: why.join("; ") } : { ok: true, blender, assets, hash: hashJson(assets) };
}
