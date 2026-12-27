import { z } from "zod";

/** How one line is said (ADR 0053): what the speaker feels, how strongly, and a sound they make before the words. */
export const EMOTIONS = ["laughing", "angry", "whispering", "scared", "sad", "happy", "screaming"] as const;
export const SOUNDS = ["laugh", "gasp", "sigh"] as const;
export type Emotion = (typeof EMOTIONS)[number];
/** 2 is the strength the voices were picked at. */
export const PLAIN_STRENGTH = 2;

export const FEELING = {
  emotion: z.enum(EMOTIONS).optional(),
  intensity: z.number().int().min(1).max(3).optional(),
  sound: z.enum(SOUNDS).optional(),
};
export type Feeling = z.infer<z.ZodObject<typeof FEELING>>;

/** What a brain wrote ("none" is its way to say nothing) as a feeling with only what there is: a plain line stays the line it always was. */
export function feelingOf(s: { emotion?: string | undefined; intensity?: number | undefined; sound?: string | undefined }): Feeling {
  const [emotion, sound] = [EMOTIONS.find((e) => e === s.emotion), SOUNDS.find((x) => x === s.sound)];
  const intensity = emotion === undefined || s.intensity === undefined || s.intensity === PLAIN_STRENGTH ? undefined : Math.min(3, Math.max(1, Math.round(s.intensity)));
  return { ...(emotion === undefined ? {} : { emotion }), ...(intensity === undefined ? {} : { intensity }), ...(sound === undefined ? {} : { sound }) };
}

const FACE: Record<Emotion, string> = {
  laughing: "laughs with the whole face, the eyes wide and bright", angry: "is angry, with a hard stare and the brows drawn down",
  whispering: "whispers, with the lips close together and hardly moving", scared: "is scared, with wide eyes and a trembling mouth",
  sad: "is sad, with lowered eyes and a slow mouth", happy: "is happy, with a warm smile", screaming: "screams, with the mouth wide open",
};
/** The same feeling as something to be seen, so a face does not stay calm under an angry voice. */
export const faceOf = (emotion: Emotion): string => FACE[emotion];
