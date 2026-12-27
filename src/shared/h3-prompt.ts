import { type Emotion, faceOf } from "@shared/feeling.ts";
import type { Series } from "@shared/series.ts";

/** One shot as the brain plans it. Characters are named, never described: the bible describes them. */
export interface PlannedShot {
  readonly cast: readonly string[];
  readonly place: string;
  readonly opens: string;
  readonly action: string;
  readonly ends: string;
  readonly camera: string;
  readonly sounds: string;
  /** The one big action, as a noun ("Juno's jump"); empty when there is none. */
  readonly once: string;
}

export const H3_FPS = 24;
/** H3 paints 17k + 5 frames; below 107 it was not tried, above 345 it does not go. */
export const H3_MIN_FRAMES = 107, H3_MAX_FRAMES = 345;
/** Two characters and the place: more pictures than that were never given to it. */
const MAX_CAST = 2;

/** The fewest frames H3 can paint that last at least this long. */
export function h3Frames(durationMs: number): number {
  const frames = Math.max(H3_MIN_FRAMES, Math.ceil((durationMs * H3_FPS / 1000 - 5) / 17 - 1e-9) * 17 + 5);
  if (frames > H3_MAX_FRAMES) throw new Error(`a shot of ${(durationMs / 1000).toFixed(1)} s is longer than H3 paints (under 15 s): split its line in two`);
  return frames;
}

const named = (series: Series, text: string) => Object.keys(series.characters).filter((c) => new RegExp(`\\b${c}\\b`, "u").test(text));
/** Everyone in a shot: H3 does not know a name it was given no picture for. */
const castOf = (series: Series, s: PlannedShot, more = "") =>
  [...new Set([...s.cast, ...named(series, [s.opens, s.action, s.ends, s.camera, s.sounds, s.once, more].join(" "))])];

/** What a shot says besides its picture, in a film whose characters talk (ADR 0044). */
export interface Spoken {
  /** The one line, by the shot's first character, in the voice of the recording that goes with it. Absent: nobody speaks. */
  readonly line?: string;
  /** What the line is in, by its English name, as H3's own tag has it: [English], [Hindi]. */
  readonly language: string;
  /** Where they look: at whoever they talk to, who is not in the picture. */
  readonly looks: string;
  /** What the speaker feels, to be seen on the face (ADR 0053). */
  readonly emotion?: Emotion;
}

/** What is wrong with a planned shot, in words the brain can be asked again with. */
export function shotProblem(series: Series, s: PlannedShot): string | undefined {
  const stranger = s.cast.find((c) => series.characters[c] === undefined);
  if (stranger !== undefined) return `${stranger} is not a character of the series`;
  if (series.places[s.place] === undefined) return `${s.place} is not a place of the series`;
  const empty = (["opens", "action", "ends", "camera", "sounds"] as const).find((k) => s[k].trim() === "");
  if (empty !== undefined) return `"${empty}" is empty`;
  if (castOf(series, s).length > MAX_CAST) return `more than ${MAX_CAST} characters are in it`;
  if (/["“”]/u.test([s.opens, s.action, s.ends, s.sounds].join(" "))) return "it has speech in quotes: these fields only say what is seen and heard";
  return undefined;
}

/** A shot goes on from the one before when it has the same place and somebody in common. */
function openingFrom(series: Series, s: PlannedShot, before: PlannedShot | undefined): string | undefined {
  if (before === undefined || before.place !== s.place) return undefined;
  const cast = castOf(series, s);
  const goesOn = castOf(series, before).some((c) => cast.includes(c)) && castOf(series, s, before.ends).length <= MAX_CAST;
  return goesOn ? before.ends : undefined;
}

const sentence = (text: string) => `${text.trim().replace(/[.\s]+$/u, "")}.`;

/**
 * The shot as an H3 prompt in Fain's six sections, and the pictures it numbers, in order. The
 * rules of the prompt-v2 test are code, not hope: it says how it ends, that the one big action
 * happens once, and it opens where the shot before ended.
 */
export function h3Prompt(series: Series, shot: PlannedShot, before?: PlannedShot, spoken?: Spoken): { prompt: string; refs: string[] } {
  const opening = openingFrom(series, shot, before);
  const cast = castOf(series, shot, opening);
  const place = series.places[shot.place];
  if (place === undefined) throw new Error(`${shot.place} is not a place of series ${series.id}`);
  const people = cast.map((name, i) => {
    const c = series.characters[name];
    if (c === undefined) throw new Error(`${name} is not a character of series ${series.id}`);
    return { ...c, name, tag: `<Subject ${i + 1}>`, n: i + 1 };
  });
  const n = people.length + 1;
  const by = (text: string) => people.reduce((t, p) => t.replaceAll(new RegExp(`\\b${p.name}\\b`, "gu"), p.tag), text);
  const only = [...new Set(people.map((p) => p.kind))]
    .map((k) => ({ k, count: people.filter((p) => p.kind === k).length }))
    .filter((x) => x.count === 1).map((x) => `There is only one ${x.k} in the scene.`);

  const speaker = people[0]?.tag ?? "";
  // The words of the prompt that was measured (docs/experiments.md, "MiniMax H3"): the mouth followed the sound to the frame.
  const talk = spoken?.line === undefined ? undefined : {
    who: `<Audio 1> is the recorded voice of ${speaker} (S1), one short ${spoken.language} line.`,
    keep: "<Audio 1>: reference - the recording is directly reused as the spoken line, with the same words, voice and timing.",
    says: `At 00:01.500 ${speaker} (S1) speaks the line of <Audio 1>, in exactly that voice, <d>[${spoken.language}] ${spoken.line}</d> The lips, jaw and cheeks move in exact time with the words. After the line the mouth closes.${spoken.emotion === undefined ? "" : ` While speaking, ${speaker} ${faceOf(spoken.emotion)}.`}`,
  };

  const prompt = [
    "subject_definitions:",
    ...people.map((p) => `${p.tag} ${p.name}, based on <Picture ${p.n}>: ${sentence(p.look)} Ignore ${sentence(p.ignore)}`),
    `<Subject ${n}> The place, based on <Picture ${n}>: ${sentence(place.look)} Ignore ${sentence(place.ignore)}`,
    ...(talk === undefined ? [] : [talk.who]),
    "",
    "summary:",
    by(`One continuous shot in ${place.what}. ${sentence(shot.action)}`),
    "",
    "retention_analysis:",
    ...people.map((p) => `Keep the face, hair, clothes, colors and proportions of ${p.tag} exactly as in <Picture ${p.n}>.`),
    `Keep the room, its colors and its layout as in <Picture ${n}>: ${sentence(place.layout)}`,
    ...(talk === undefined ? [] : [talk.keep]),
    `The look is ${sentence(series.style)}`,
    "",
    "detailed_description:",
    `${opening === undefined ? "The shot opens with this" : "It continues the shot before and opens with this"}: ${by(sentence(opening ?? shot.opens))}`,
    by(sentence(shot.action)),
    ...(shot.once.trim() === "" ? [] : [by(`${shot.once.trim()} happens exactly once in the whole video.`)]),
    ...(spoken === undefined ? [] : [`${speaker} looks ${sentence(spoken.looks)} The whole face is clearly visible.`]),
    ...(talk === undefined ? [] : [talk.says]),
    `The shot ends with this: ${by(sentence(shot.ends))}`,
    `Camera: ${by(sentence(shot.camera))} No cuts.`,
    ...only,
    ...(spoken === undefined ? [] : ["Nobody else is in the picture."]),
    `${talk === undefined ? "No dialogue." : "No other dialogue."} No narration. No subtitles. No visible text.`,
    "",
    "overall_soundscape:",
    `${by(sentence(shot.sounds))}${talk === undefined ? "" : " No other voices."}`,
    "",
    "non_diegetic_music:",
    "N/A",
  ].join("\n");
  return { prompt, refs: [...people.map((p) => p.picture), place.picture] };
}

/** The shot in a plain sentence, nobody by name: what somebody looking at it is told it should show. */
export function aboutShot(series: Series, shot: PlannedShot): string {
  const plain = Object.entries(series.characters).reduce((t, [name, c]) => t.replaceAll(new RegExp(`\\b${name}\\b`, "gu"), `the ${c.kind}`), shot.action);
  const said = plain.trim().replace(/[.\s]+$/u, "");
  return `${said.charAt(0).toUpperCase()}${said.slice(1)} in ${series.places[shot.place]?.what ?? shot.place}`;
}
