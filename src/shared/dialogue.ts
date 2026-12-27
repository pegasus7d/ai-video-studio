import { z } from "zod";
import { aboutShot, h3Prompt, type PlannedShot, shotProblem } from "@shared/h3-prompt.ts";
import { type Feeling, feelingOf } from "@shared/feeling.ts";
import { type Series, voiceOf } from "@shared/series.ts";
import { styleWords } from "@shared/voice-style.ts";

/**
 * Characters who talk to each other (ADR 0044): scenes, each in one place, cut from one speaker to
 * the other. A shot has one character and at most one line, because H3 is given one recording.
 */
const words = z.string();
export const DialogueScript = z.object({
  scenes: z.array(z.object({
    place: words,
    shots: z.array(z.object({ who: words, line: words, opens: words, action: words, ends: words, camera: words, sounds: words,
      emotion: words.optional(), intensity: z.number().optional(), sound: words.optional() })),
  })),
});
export type DialogueScript = z.infer<typeof DialogueScript>;
type Shot = DialogueScript["scenes"][number]["shots"][number];

/** A shot of a talking film with no line and no clip: long enough to see a face. The bed plays through it. */
export const SILENT_SHOT_MS = 2000;

/** About 9 s of Kokoro: with the seconds H3 waits before it speaks, near the longest clip it paints. */
const MAX_LINE_WORDS = 20;

/** The other characters are not in the picture, and H3 does not know a name it was given no picture for. */
function planned(series: Series, place: string, s: Shot): PlannedShot {
  const others = Object.keys(series.characters).filter((name) => name !== s.who);
  const alone = (text: string) => others.reduce((t, name) => t.replaceAll(new RegExp(`\\b${name}\\b`, "gu"), "somebody out of the picture"), text);
  return { cast: [s.who], place, opens: alone(s.opens), action: alone(s.action), ends: alone(s.ends), camera: alone(s.camera), sounds: alone(s.sounds), once: "" };
}

/** What is wrong with a script, and where, in words the brain can be asked again with. */
export function scriptProblem(series: Series, script: DialogueScript, maxShots: number): string | undefined {
  const all = script.scenes.flatMap((scene, i) => scene.shots.map((shot, n) => ({ shot, place: scene.place, at: `scene ${i + 1}, shot ${n + 1}` })));
  if (all.length === 0) return "it has no shots";
  if (all.length > maxShots) return `it has ${all.length} shots: at most ${maxShots}`;
  for (const { shot, place, at } of all) {
    const line = shot.line.trim();
    const names = Object.keys(series.characters).join("|");
    const problem = shotProblem(series, planned(series, place, shot))
      ?? (line.split(/\s+/u).length > MAX_LINE_WORDS ? `its line is longer than ${MAX_LINE_WORDS} words` : undefined)
      ?? (new RegExp(`\\b(?:${names})\\s*:`, "u").test(line) ? "its line has a name and a colon: two speakers, or a label; give only the words one character says" : undefined)
      ?? (/[<>[\]*]/u.test(line) ? "its line has signs nobody can say" : undefined);
    if (problem !== undefined) return `${at}: ${problem}`;
  }
  return all.some(({ shot }) => shot.line.trim() !== "") ? undefined : "nobody says anything in it";
}

/** About what the brain writes in one answer, with room to spare. */
const PART_SHOTS = 20;

/** A long film is more than one answer: each paragraph of its story is a part, with its share of the shots. */
export function dialogueParts(story: string, maxShots: number): Array<{ story: string; shots: number }> {
  if (maxShots <= PART_SHOTS) return [{ story, shots: maxShots }];
  const parts = story.split(/\n\s*\n/u).map((p) => p.trim()).filter((p) => p !== "");
  const shots = Math.floor(maxShots / parts.length);
  if (shots > PART_SHOTS) throw new Error(`a film of ${maxShots} shots is written a paragraph at a time, ${PART_SHOTS} shots at most in each: give its story at least ${Math.ceil(maxShots / PART_SHOTS)} paragraphs, with an empty line between (it has ${parts.length})`);
  return parts.map((p) => ({ story: p, shots: Math.max(1, shots) }));
}

/** The languages characters talk in, by the name H3 is told. */
export const TALKS_IN: Readonly<Record<string, string>> = { en: "English", hi: "Hindi" };

/** One shot, ready to be a beat: `text` is the line, or without one what is seen. */
export interface DialogueShot {
  readonly text: string;
  readonly prompt: string;
  readonly about: string;
  readonly refs: readonly string[];
  /** The speaker's voice; absent when nobody speaks. */
  readonly voice?: string;
  readonly who?: string;
  /** The words of their style that change the sound. */
  readonly style?: string;
  /** How this line is said (ADR 0053). */
  readonly feeling?: Feeling;
}

export function dialogueShots(series: Series, script: DialogueScript, language = "en"): DialogueShot[] {
  const said = TALKS_IN[language];
  if (said === undefined) throw new Error(`a film whose characters talk is in ${Object.values(TALKS_IN).join(" or ")}, not "${language}"`);
  return script.scenes.flatMap((scene) => {
    // Shot and reverse shot: whoever comes first in the scene looks right all through it, and the other left.
    const order = [...new Set(scene.shots.map((s) => s.who))];
    return scene.shots.map((s, i) => {
      const shot = planned(series, scene.place, s);
      const before = scene.shots.slice(0, i).findLast((b) => b.who === s.who);
      const line = s.line.trim().replaceAll(/^["“”]+|["“”]+$/gu, "");
      const looks = `past the camera to the ${order.indexOf(s.who) % 2 === 0 ? "right" : "left"}, at somebody out of the picture`;
      const feeling = feelingOf(s);
      const { prompt, refs } = h3Prompt(series, shot, before && planned(series, scene.place, before), { looks, language: said, ...(line === "" ? {} : { line }), ...(feeling.emotion === undefined ? {} : { emotion: feeling.emotion }) });
      const about = aboutShot(series, shot);
      const style = styleWords(series.characters[s.who]?.voiceStyle ?? "");
      return line === "" ? { text: about, prompt, about, refs } : { text: line, prompt, about, refs, who: s.who, voice: voiceOf(series, s.who, language), ...(style === "" ? {} : { style }), ...(Object.keys(feeling).length === 0 ? {} : { feeling }) };
    });
  });
}
