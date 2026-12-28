import type { Emotion } from "@shared/feeling.ts";
import { faceOf } from "@shared/feeling.ts";

/**
 * H3's prompt for a shot of an episode (ADR 0056). It opens on a picture made for it, where `h3-prompt.ts` puts a character
 * into a place: that is what Episode 1's shots were painted with. The sections and the words round a line are the measured ones.
 */
export interface EpisodePrompt {
  readonly moves: string; readonly style: string; readonly place: string; readonly sounds: string; readonly language: string;
  /** Who is seen speaking: what they look like, and whether <Picture 2> is their approved close-up. */
  readonly speaker?: { readonly name: string; readonly look?: string | undefined; readonly closeUp: boolean } | undefined;
  readonly line?: string | undefined; readonly emotion?: Emotion | undefined;
}
const sentence = (t: string): string => `${t.trim().replace(/[.\s]+$/u, "")}.`;

export function episodePrompt(p: EpisodePrompt): string {
  const { speaker, line } = p;
  const who = speaker === undefined ? undefined : "<Subject 1>";
  const named = (t: string) => (speaker === undefined ? t : t.replaceAll(speaker.name, "<Subject 1>"));
  const talk = who !== undefined && line !== undefined;
  const act = sentence(named(p.moves));
  return [
    "subject_definitions:",
    ...(speaker === undefined ? [] : [`<Subject 1> ${speaker.name}${speaker.look === undefined ? "" : `, ${speaker.look.trim().replace(/\.$/u, "")}`}, based on <Picture 1>${speaker.closeUp ? " and <Picture 2>" : ""}.`]),
    `The place: ${sentence(p.place === "" ? "as in <Picture 1>" : p.place)}`,
    ...(talk ? [`<Audio 1> is the recorded voice of ${who} (S1), one short ${p.language} line.`] : []),
    "", "summary:", `[reference generation] One continuous shot. ${act}`,
    "", "retention_analysis:",
    "The video opens exactly as in <Picture 1>: the same framing, place, light and colors. Keep every face, hair, clothes and proportions as in the pictures.",
    ...(talk ? ["<Audio 1>: reference - the recording is directly reused as the spoken line, with the same words, voice and timing."] : []),
    `The look is ${sentence(p.style)}`,
    "", "detailed_description:", `The shot opens as <Picture 1>. ${act}`,
    ...(talk ? [`At 00:00.500 ${who} (S1) speaks the line of <Audio 1>, in exactly that voice, <d>[${p.language}] ${line}</d> The lips, jaw and cheeks move in exact time with the words. After the line the mouth closes.${p.emotion === undefined ? "" : ` While speaking, ${who} ${faceOf(p.emotion)}.`} The whole face is clearly visible.`] : ["Nobody speaks, and every mouth stays closed."]),
    "Camera: still. No cuts.",
    `${talk ? "No other dialogue." : "No dialogue."} No narration. No subtitles. No visible text.`,
    "", "overall_soundscape:", `${sentence(p.sounds === "" ? "A quiet place" : p.sounds)}${talk ? " No other voices." : ""}`,
    "", "non_diegetic_music:", "N/A",
  ].join("\n");
}
