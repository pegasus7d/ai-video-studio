import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { type Acting, actedAvailable, speakActed } from "@shared/acted-voice.ts";
import { type Emotion, PLAIN_STRENGTH } from "@shared/feeling.ts";
import "@stages/tts/schema.ts";

/**
 * ZONOS3-Mini (weights Apache-2.0, code MIT): Vikram's voice, and the scream (ADR 0053). A feeling is a dial with a
 * dose. A few dials pushed at once took Vikram from 118 to 364 Hz, so a feeling turns one, on top of what makes the voice
 * that person's. It has no tags: a laugh is written in the line ("हा हा हा").
 */
const DIAL: Record<Emotion, (dose: number) => Record<string, number>> = {
  laughing: (d) => ({ "emotions.happy": d }), angry: (d) => ({ "emotions.angry": d }), whispering: (d) => ({ "delivery.whisper": d }),
  scared: (d) => ({ "emotions.scared": d }), sad: (d) => ({ "emotions.sad": d }), happy: (d) => ({ "emotions.happy": d }),
  screaming: (d) => ({ "mood.arousal": d + 1 }),
};
const OWN: Record<string, Record<string, number>> = { Arjun: { "texture.deep": 2, "texture.authoritative": 2, "pitch.pitch": -1 } };

const acting: Acting = {
  engine: "zonos3",
  voices: { Arjun: { name: "Arjun_hi_M_1", seed: 1 }, Ananya: { name: "Ananya_hi_F_1", seed: 2 } },
  control: (voice, { emotion, intensity = PLAIN_STRENGTH, sound }) => ({
    control: { controls: { ...OWN[voice], ...(emotion === undefined ? {} : DIAL[emotion](intensity)) } },
    ...(sound === undefined ? {} : { missing: sound }),
  }),
};

export default defineProvider<"tts", { check: string }>({
  meta: {
    id: "mlx/zonos3", stage: "tts", backend: "mlx",
    // The whole program peaked at 4.7 GB, and whisper-large-v3-turbo (1.6 GB) is beside it.
    ramGB: 6.5, heavy: true, costPerUnit: 0, quality: 0.9, version: "1.0.0",
  },
  params: z.strictObject({ /** The whisper that hears whether the words were said. */ check: z.string().default("mlx-community/whisper-large-v3-turbo") }),
  weights: (params) => [params.check],
  isAvailable: () => actedAvailable(acting),
  async *run(units, params, ctx) { yield* speakActed(acting, units, params.check, ctx); },
});
