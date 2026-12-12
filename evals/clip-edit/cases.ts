import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TimelineV2 } from "@core/timeline.ts";
import { buildFootage, type FootageInput } from "@stages/compose/footage.ts";
import { clipCatalogue } from "@shared/clip-catalogue.ts";

/**
 * The `clip-edit` corpus (plan 07 §3.2, S7): thirty instructions over one footage film
 * of three clips — a talking intro, a beach clip, a silent drone shot — each with a
 * predicate over the FILM that results (not over the ops: two batches that make the
 * same film are the same answer), the clips it is about (`scope`, for the collateral
 * count), and a reference answer in `oracle.json`.
 *
 * Three cases are vague or impossible on purpose; a question is the right answer there.
 */
export interface ClipCase {
  readonly u: string;
  /** The clips this instruction is about. A staged change outside them is collateral. */
  readonly scope: ReadonlyArray<string>;
  /** `after` is undefined when nothing was staged. */
  readonly expect: (after: TimelineV2 | undefined, ask: string) => boolean;
}
export interface ClipOracle { readonly u: string; readonly ask?: string; readonly ops?: ReadonlyArray<Record<string, unknown>> }

const dir = import.meta.dir;
export const FILM: TimelineV2 = buildFootage(JSON.parse(readFileSync(join(dir, "fixtures", "clips.json"), "utf8")) as FootageInput);
export const CATALOGUE = clipCatalogue(FILM);

const INTRO = "clip-0000";
const BEACH = "clip-0001";
const DRONE = "clip-0002";
const ALL = [INTRO, BEACH, DRONE];
const filmMs = (t: TimelineV2) => t.segments[0]!.durationMs;
const order = (t: TimelineV2) => t.segments[0]!.shots.map((s) => s.id);
const video = (t: TimelineV2, id: string) => {
  const e = t.segments[0]!.shots.find((s) => s.id === id)?.elements[0];
  return e?.kind === "video" ? e : undefined;
};
const outOf = (t: TimelineV2, id: string) => { const v = video(t, id); return v === undefined ? -1 : v.inMs + v.durationMs * v.rate; };
const gain = (t: TimelineV2, id: string) => t.audio.find((a) => a.linkId === `${id}-v`)?.gainDb;
/** Source ranges still on screen from one asset. */
const kept = (t: TimelineV2, asset: string) => t.segments[0]!.shots.flatMap((s) => {
  const v = s.elements[0];
  return v?.kind === "video" && v.assetId === asset ? [[v.inMs, v.inMs + v.durationMs * v.rate] as const] : [];
});
const said = (t: TimelineV2, asset: string, word: (w: string) => boolean) => (FILM.sources?.[asset]?.words ?? [])
  .filter((w) => word(w.word))
  .some((w) => kept(t, asset).some(([a, b]) => (w.startMs + w.endMs) / 2 > a && (w.startMs + w.endMs) / 2 < b));
const filler = (w: string) => /^(um|uh)\W*$/iu.test(w);
const pip = (t: TimelineV2, over: string, at: (f: { x: number; y: number; w: number }) => boolean) =>
  t.segments[0]!.overlays.some((o) => o.kind === "video" && o.assetId === DRONE && at(o.frame) &&
    order(t).includes(over) && t.segments[0]!.shots.some((s) => s.id === over && o.startMs >= s.startMs && o.startMs < s.startMs + s.durationMs));
const asked = (_t: TimelineV2 | undefined, a: string) => a !== "";

const c = (u: string, scope: ReadonlyArray<string>, expect: (t: TimelineV2) => boolean): ClipCase =>
  ({ u, scope, expect: (t) => t !== undefined && expect(t) });

export const CASES: ReadonlyArray<ClipCase> = [
  c("cut the first 2 seconds of clip 1", [INTRO], (t) => video(t, INTRO)?.inMs === 2000),
  c("trim clip 2 so it ends at 17 seconds", [BEACH], (t) => Math.abs(outOf(t, BEACH) - 17_000) <= 2),
  c("put the drone shot first", [DRONE], (t) => order(t)[0] === DRONE),
  c("swap the first two clips", [INTRO, BEACH], (t) => order(t).join() === [BEACH, INTRO, DRONE].join()),
  c("move clip 1 to the end", [INTRO], (t) => order(t).at(-1) === INTRO),
  c("delete the drone footage", [DRONE], (t) => !order(t).includes(DRONE) && order(t).length === 2),
  c("remove clip 2", [BEACH], (t) => !order(t).includes(BEACH) && order(t).length === 2),
  c("remove the ums and uhs from the intro", [INTRO], (t) => !said(t, INTRO, filler) && said(t, INTRO, (w) => w === "welcome")),
  c("cut out all the filler words in clip 2", [BEACH], (t) => !said(t, BEACH, filler) && said(t, BEACH, (w) => w === "amazing.")),
  c("take out the long pause in the beach clip", [BEACH],
    (t) => kept(t, BEACH).reduce((n, [a, b]) => n + b - a, 0) <= 20_000 - 5000 && said(t, BEACH, (w) => w === "Okay,")),
  c("cut the line \"we're going to the beach\" from clip 1", [INTRO],
    (t) => !said(t, INTRO, (w) => w === "going") && said(t, INTRO, (w) => w === "Today,")),
  c("speed up the drone shot 2x", [DRONE], (t) => video(t, DRONE)?.rate === 2),
  c("play clip 2 in slow motion", [BEACH], (t) => (video(t, BEACH)?.rate ?? 1) < 1),
  c("slow the drone clip down to half speed", [DRONE], (t) => video(t, DRONE)?.rate === 0.5),
  c("mute the beach clip", [BEACH], (t) => video(t, BEACH)?.keepAudio === false),
  c("turn down the sound on clip 1", [INTRO], (t) => (gain(t, INTRO) ?? 0) < 0),
  c("put the drone shot in the bottom right corner during the intro", [INTRO, DRONE], (t) => pip(t, INTRO, (f) => f.x > 0.5 && f.y > 0.5 && f.w < 0.5)),
  c("show clip 3 picture-in-picture in the top left of clip 2", [BEACH, DRONE], (t) => pip(t, BEACH, (f) => f.x < 0.5 && f.y < 0.5 && f.w < 0.5)),
  c("show the drone footage on the right half of the screen over clip 2", [BEACH, DRONE], (t) => pip(t, BEACH, (f) => f.x >= 0.5)),
  c("crossfade from the intro into the beach clip", [BEACH], (t) => t.segments[0]!.shots.find((s) => s.id === BEACH)?.transitionIn.kind === "crossfade"),
  c("add a dip to black before the drone shot", [DRONE], (t) => t.segments[0]!.shots.find((s) => s.id === DRONE)?.transitionIn.kind === "dip"),
  c("split clip 2 at 10 seconds", [BEACH], (t) => kept(t, BEACH).some(([a]) => a === 10_000) && kept(t, BEACH).length === 2),
  c("split the beach clip in half and put the drone shot in between", [BEACH, DRONE], (t) => {
    const o = order(t);
    return kept(t, BEACH).length === 2 && o.indexOf(DRONE) > o.indexOf(BEACH) && o.indexOf(DRONE) < o.lastIndexOf(o.filter((id) => id.startsWith(BEACH)).at(-1)!);
  }),
  c("start with the beach clip, then the intro, then the drone", [BEACH], (t) => order(t).join() === [BEACH, INTRO, DRONE].join()),
  c("cut the intro down to just the first 5 seconds", [INTRO], (t) => video(t, INTRO)?.inMs === 0 && Math.abs(outOf(t, INTRO) - 5000) <= 2),
  c("drop the last 4 seconds of the drone shot", [DRONE], (t) => Math.abs(outOf(t, DRONE) - 8000) <= 2),
  c("keep the sound of the beach clip but make it quieter", [BEACH], (t) => video(t, BEACH)?.keepAudio === true && (gain(t, BEACH) ?? 0) < 0),
  { u: "make it shorter", scope: ALL, expect: (t, a) => asked(t, a) || (t !== undefined && filmMs(t) < filmMs(FILM)) },
  { u: "make it better", scope: ALL, expect: (t, a) => asked(t, a) || t !== undefined },
  { u: "add some music under it", scope: ALL, expect: (t, a) => asked(t, a) && t === undefined },
];

export const ORACLE = JSON.parse(readFileSync(join(dir, "oracle.json"), "utf8")) as ReadonlyArray<ClipOracle>;

/** Everything a score is about. Editing any of it makes the baseline stale (E5). */
export const CORPUS_FILES = ["cases.ts", "oracle.json", "fixtures/clips.json"].map((f) => join(dir, f));
