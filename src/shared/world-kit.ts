import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { type Hash, hashJson } from "@core/hash.ts";
import type { CastShot } from "@shared/cast-subjects.ts";
import { assetFile, blenderBin, libraryDir, SubjectLibrary } from "@shared/subject-library.ts";

/**
 * Whole shots in 3D (`models/blender/world.yaml`, ADR 0038) as the motion under a repaint
 * (ADR 0039): which shots of a film become one, and the job `sidecars/blender_world.py` reads.
 */
/** What makes a kit shot usable in a film: whose it is, the words that call for it, its picture and its motion. */
const Repaint = z.strictObject({
  asset: z.string().min(1), words: z.array(z.string().min(1)).min(1),
  picture: z.string().min(1), motion: z.string().min(1),
});
const Named = z.looseObject({ scan: z.string().min(1) });
/** Loose on purpose: the numbers an act reads are the script's business; the names are checked here. */
const World = z.object({
  subjects: z.record(z.string(), Named),
  moods: z.record(z.string(), z.looseObject({ sky: z.string().min(1) })),
  settings: z.record(z.string(), z.looseObject({ pieces: z.array(Named), scatter: z.array(Named).optional() })),
  shots: z.record(z.string(), z.looseObject({ act: z.string(), subject: z.string(), setting: z.string(), mood: z.string(),
    seconds: z.number().positive(), repaint: Repaint.optional() })),
});
/** `files`: every scan and sky a repaintable shot stands on; `credits`: the lines their licences ask for, by shot. */
export type WorldKit = z.infer<typeof World> & { readonly assets: string[]; readonly scans: Readonly<Record<string, string>>;
  readonly files: string[]; readonly credits: Readonly<Record<string, string[]>>; readonly hash: Hash };

/** What Wan was trained on, and what a window is: 33 frames, the first shared with the window before. */
export const REPAINT_FPS = 16;
const WINDOW = 33;
/** Poly Haven's 2k skies: at a repaint's size nobody sees the 8k. */
const small = (sky: string) => sky.replace(/_\d+k\.hdr$/u, "_2k.hdr");

export function loadKit(): WorldKit {
  const read = (name: string): unknown => parse(readFileSync(join(libraryDir(), name), "utf8"), { merge: true });
  const world = World.parse(read("world.yaml"));
  const library = SubjectLibrary.parse(read("assets.yaml"));
  const file = (scan: string) => library.scans[scan]?.file ?? `(no scan named ${scan})`;
  const used = (s: WorldKit["shots"][string]) => {
    const place = world.settings[s.setting];
    return [world.subjects[s.subject]?.scan ?? s.subject, ...[...(place?.pieces ?? []), ...(place?.scatter ?? [])].map((p) => p.scan)];
  };
  const offered = Object.entries(world.shots).filter(([, s]) => s.repaint !== undefined);
  return {
    ...world, assets: library.assets.map((a) => a.id),
    scans: Object.fromEntries(Object.keys(library.scans).map((n) => [n, file(n)])),
    files: [...new Set(offered.flatMap(([, s]) => [...used(s).map(file), small(file(world.moods[s.mood]?.sky ?? s.mood))]))],
    credits: Object.fromEntries(offered.map(([n, s]) => [n, [...new Set(used(s).flatMap((u) => library.scans[u]?.credit ?? []))]])),
    hash: hashJson([world, library.scans]),
  };
}

type KitReady = { readonly ok: true; readonly blender: string; readonly kit: WorldKit } | { readonly ok: false; readonly reason: string };

/** Blender and every scan a repaintable shot needs, or every missing piece at once. */
export function kitReady(): KitReady {
  let kit: WorldKit;
  try { kit = loadKit(); } catch (err) { return { ok: false, reason: `${libraryDir()}/world.yaml: ${String(err)}` }; }
  const blender = blenderBin();
  const why = [
    ...(blender === undefined ? [`no Blender at ${process.env["AVS_BLENDER_BIN"] ?? "~/Applications or /Applications"} — install Blender 5.2 LTS, or set AVS_BLENDER_BIN`] : []),
    ...kit.files.map(assetFile).filter((f) => !existsSync(f)).map((f) => `missing ${f} — see \`scans\` in models/blender/assets.yaml, or set AVS_BLENDER_ASSETS`),
  ];
  return blender === undefined || why.length > 0 ? { ok: false, reason: why.join("; ") } : { ok: true, blender, kit };
}

/**
 * The film's repainted shots: a cast line (ADR 0033) that names what a kit shot is about
 * becomes that shot, each kit shot once, `budget` at most. Its picture is then a whole one,
 * the look the repaint copies, not an empty place with an animal laid over it.
 * ponytail: words, first match in film order; let qwen pick from the kit by enum once it holds more than a few shots.
 */
export function heroShots(kit: WorldKit, cast: ReadonlyArray<CastShot>, lines: ReadonlyArray<string>, budget: number): CastShot[] {
  const free = new Map(Object.entries(kit.shots).flatMap(([name, s]) => (s.repaint === undefined ? [] : [[name, s.repaint] as const])));
  let left = budget;
  return cast.map((shot, i) => {
    if (left === 0 || shot.subject === undefined) return shot;
    const said = new Set((lines[i] ?? "").toLowerCase().match(/\p{L}+/gu));
    const hit = [...free].find(([, r]) => r.asset === shot.subject?.asset && r.words.some((w) => said.has(w)));
    if (hit === undefined) return shot;
    const [name, { picture, motion }] = hit;
    free.delete(name);
    left--;
    return { world: { shot: name, motion }, picture };
  });
}

/** `heroShots` with the kit on this machine; without it every shot stays as cast, and `say` hears why. */
export function repainted(cast: CastShot[], lines: ReadonlyArray<string>, budget = 0, say: (why: string) => void = () => {}): CastShot[] {
  if (budget === 0) return cast;
  const r = kitReady();
  if (r.ok) return heroShots(r.kit, cast, lines, budget);
  say(`no repainted shots: ${r.reason}`);
  return cast;
}

/** For a cache key: the kit a budget would read, and nothing at all without one. */
export const kitIdentity = (budget = 0): { kit?: Hash | "none" } => { if (budget === 0) return {}; const r = kitReady(); return { kit: r.ok ? r.kit.hash : "none" }; };

const fourNPlus1 = (seconds: number) => Math.floor((seconds * REPAINT_FPS - 1) / 4) * 4 + 1;

/** How many of an act's frames a shot needs: 4n + 1, no more than it plays, the act has, or `cap`. */
export const actFrames = (seconds: number, durationMs: number, cap: number): number =>
  Math.max(5, Math.min(fourNPlus1(seconds), Math.ceil(((durationMs / 1000) * REPAINT_FPS - 1) / 4) * 4 + 1, cap));

/** The windows a shot is painted in; each starts on the last frame of the one before. */
export function windowsOf(frames: number): Array<{ first: number; frames: number }> {
  const out = [{ first: 0, frames: Math.min(WINDOW, frames) }];
  for (let first = WINDOW - 1; first < frames - 1; first += WINDOW - 1) out.push({ first, frames: Math.min(WINDOW, frames - first) });
  return out;
}

/** The job, every name looked up. `frames` stays the act's own, so its first half is not a faster whole. */
export function worldJob(kit: WorldKit, shot: string, o: { width: number; height: number; frames: number }) {
  const s = kit.shots[shot]!;
  const [place, mood, bird] = [kit.settings[s.setting]!, kit.moods[s.mood]!, kit.subjects[s.subject]!];
  const path = (scan: string) => assetFile(kit.scans[scan]!);
  const sky = small(path(mood.sky));
  return {
    ...place, ...s, bird: { ...bird, file: path(bird.scan) }, mood: { ...mood, sky, skySmall: sky },
    scans: Object.fromEntries([...place.pieces, ...(place.scatter ?? [])].map((p) => [p.scan, path(p.scan)])),
    fps: REPAINT_FPS, frames: fourNPlus1(s.seconds), only: Array.from({ length: o.frames }, (_v, i) => i), count: o.frames,
    width: o.width, height: o.height, samples: 8, shadowPool: "128", textures: "CLAMP_512", raytracing: false, depth: true, colour: false,
  };
}
