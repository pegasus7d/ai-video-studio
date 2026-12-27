import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { type Acting, actedAvailable, speakActed } from "@shared/acted-voice.ts";
import type { Emotion } from "@shared/feeling.ts";
import "@stages/tts/schema.ts";

/**
 * Libra-TTS (Apache-2.0, 0.3 B): Betaal's voice (ADR 0053). It has fixed voices, a style a line and sounds as tags.
 * It has no angry style, so anger is its dramatic one with a shout, and no strengths: 1 leaves the tag out, 3 is as 2.
 */
const TAGS = { laugh: "<laugh> ", gasp: "<gasp> ", sigh: "<sigh> " } as const;
const STYLES: Record<Emotion, { style: string; before?: string }> = {
  laughing: { style: "dramatic", before: TAGS.laugh }, angry: { style: "dramatic", before: "<shout> " }, whispering: { style: "whispering" },
  scared: { style: "frightened", before: TAGS.gasp }, sad: { style: "sad", before: TAGS.sigh }, happy: { style: "cheerful" },
  screaming: { style: "frightened", before: "<gasp> <shout> " },
};
// Seed 2 is the take of Bob's that was picked, for his lines and for his laugh.
const voices = Object.fromEntries(["Bob", "Omar", "Jon", "Sam", "Nina", "Sofia", "Aliya"].map((v) => [v, { name: v.toLowerCase(), seed: 2 }]));

const acting: Acting = {
  engine: "libra", voices,
  control: (_voice, { emotion, intensity, sound }) => {
    const { style, before: tag } = emotion === undefined ? {} as { style?: string; before?: string } : STYLES[emotion];
    const own = intensity === 1 ? undefined : tag;
    const before = [sound === undefined || own?.includes(TAGS[sound]) === true ? "" : TAGS[sound], own ?? ""].join("");
    return { control: { ...(before === "" ? {} : { before }), ...(style === undefined ? {} : { style }) } };
  },
};

export default defineProvider<"tts", { check: string }>({
  meta: {
    id: "mlx/libra", stage: "tts", backend: "mlx",
    // 1.4 GB at its peak, and whisper-large-v3-turbo (1.6 GB) beside it.
    ramGB: 3.5, heavy: true, costPerUnit: 0, quality: 0.9, version: "1.0.0",
  },
  params: z.strictObject({ /** The whisper that hears whether the words were said. */ check: z.string().default("mlx-community/whisper-large-v3-turbo") }),
  weights: (params) => [params.check],
  isAvailable: () => actedAvailable(acting),
  async *run(units, params, ctx) { yield* speakActed(acting, units, params.check, ctx); },
});
