import { relative } from "node:path";
import type { Artifact } from "@core/db/schema.ts";
import { outOf } from "@core/manifest.ts";
import type { RunContext } from "@core/run-context.ts";
import { TimelineV2, type Timeline } from "@core/timeline.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import type { ComposeInput } from "@stages/compose/input.ts";
import { SfxOut } from "@stages/sfx/schema.ts";
import { cuesOf } from "@shared/sounds.ts";
import { namedShots } from "@shared/sub-shots.ts";

/**
 * How loud a sound is laid, beside a voice of about -24 LUFS and before it steps back under one: something heard once
 * is meant to be noticed, something that lies under the shot is not. The mix as a whole is levelled afterwards.
 */
const ONCE_LUFS = -26, LOOP_LUFS = -36;
/** How long a loop overlaps itself, and how long it takes to come and go. */
const OVERLAP_MS = 1000;

type Sounds = NonNullable<ComposeInput["sounds"]>;
type Track = TimelineV2["audio"][number];

/** What was asked for and made, for `compose`'s input; its files go into `assets`. One that could not be made is left out: the film ships without it. */
export function soundsOf(upstream: ReadonlyArray<Artifact>, ctx: Pick<RunContext, "request" | "artifactsDir">, assets: Record<string, string>): Array<Sounds[number]> | undefined {
  const made = new Map(upstream.filter((a) => a.stage === "sfx").map((a) => [a.unitId, outOf(a, SfxOut)]));
  if (made.size === 0) return undefined;
  const sounds = cuesOf(ctx.request.fixtureDir).flatMap(({ key, ask, ...where }) => {
    const sound = made.get(key);
    if (sound === undefined) return [];
    assets[key] = relative(ctx.artifactsDir, sound.audioPath);
    return [{ assetId: key, durationMs: sound.durationMs, lufs: sound.lufs, loops: ask.loops, ...where }];
  });
  return sounds.length === 0 ? undefined : sounds;
}

interface Span { readonly id: string; readonly startMs: number; readonly durationMs: number }

/** The copies of a loop that fill a span, each fading into the next. */
function laid(startMs: number, endMs: number, lengthMs: number): Array<Pick<Track, "startMs" | "outMs" | "fadeInMs" | "fadeOutMs">> {
  const out = [];
  const step = Math.max(1, lengthMs - Math.min(OVERLAP_MS, Math.floor(lengthMs / 2)));
  for (let at = startMs; ; at += step) {
    const outMs = Math.min(lengthMs, endMs - at);
    const fade = Math.min(OVERLAP_MS, Math.floor(outMs / 2));
    out.push({ startMs: at, outMs, fadeInMs: fade, fadeOutMs: fade });
    if (at + lengthMs >= endMs) return out;
  }
}

/**
 * The film's sound effects (ADR 0055), put where its shots are. `still` is the film before clips or a narrator went
 * over it, where every beat is still its own shot. A sound whose shot was cut goes with it.
 */
export function withSounds(film: Timeline, still: Timeline, sounds: Sounds | undefined, say: (message: string) => void = () => undefined): Timeline {
  if (sounds === undefined || sounds.length === 0) return film;
  const spans = new Map<string, Span>(namedShots(still.segments.flatMap((s): Span[] => [...s.shots])).map((s) => [s.id, s]));
  const filmEnd = Math.max(...still.segments.map((s) => s.startMs + s.durationMs));
  const tracks = sounds.flatMap((s, i): Track[] => {
    const shots = Array.from({ length: s.last - s.first + 1 }, (_, n) => spans.get(`shot-${String(s.first + n).padStart(4, "0")}`)).filter((x) => x !== undefined);
    const [first, last] = [shots[0], shots.at(-1)];
    if (first === undefined || last === undefined) { say(`sound ${i + 1} is not in the film: shot ${s.first + 1} is not`); return []; }
    const startMs = first.startMs + s.atMs, endMs = last.startMs + last.durationMs;
    if (startMs >= endMs) { say(`sound ${i + 1} is not in the film: shot ${s.first + 1} is over before ${s.atMs / 1000} s`); return []; }
    const base = { assetId: s.assetId, role: "sfx" as const, inMs: 0, gainDb: Math.round(((s.loops ? LOOP_LUFS : ONCE_LUFS) - s.lufs + s.gainDb) * 10) / 10 };
    // Heard once, it rings on over the cut, and ends with the film.
    if (!s.loops) return [{ ...base, id: `sfx-${i}`, startMs, outMs: Math.min(s.durationMs, filmEnd - startMs), fadeInMs: 0, fadeOutMs: 0 }];
    return laid(startMs, endMs, s.durationMs).map((t, n) => ({ ...base, ...t, id: `sfx-${i}-${n}` }));
  });
  if (tracks.length === 0) return film;
  const t = upgrade(film);
  return TimelineV2.parse({ ...t, audio: [...t.audio, ...tracks] });
}
