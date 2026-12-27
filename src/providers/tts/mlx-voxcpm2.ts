import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { type Acting, actedAvailable, speakActed } from "@shared/acted-voice.ts";
import { type Emotion, PLAIN_STRENGTH } from "@shared/feeling.ts";
import "@stages/tts/schema.ts";

/**
 * VoxCPM2 (Apache-2.0, 8 bit): the scared village woman (ADR 0053), and the only one that truly whispers. It makes a
 * voice from a description, somebody else each time, so a voice here is a description and a recording it goes on from.
 */
const HOW: Record<Emotion, readonly [string, string, string]> = {
  laughing: ["amused, chuckling voice", "laughing out loud, playful voice", "roaring with laughter, breathless voice"],
  angry: ["annoyed, firm voice", "angry, sharp and forceful voice", "furious, shouting voice"],
  whispering: ["speaking softly and quietly", "whispering very quietly, breathy voice", "whispering almost without a sound, breathy voice"],
  scared: ["uneasy, hushed voice", "terrified, whispering very quietly, trembling breathy voice", "terrified, gasping, voice shaking and breaking"],
  sad: ["a little sad, soft voice", "sad, slow and heavy voice", "crying, voice breaking"],
  happy: ["warm, friendly voice", "happy, bright and lively voice", "overjoyed, excited voice"],
  screaming: ["crying out in fear", "gasping and then screaming in terror", "screaming in terror at the top of her voice"],
};
const WHO: Record<string, string> = { Asha: "Village woman in her 30s" };

const acting: Acting = {
  engine: "voxcpm2",
  voices: { Asha: { name: "asha", seed: 1 } },
  control: (voice, { emotion, intensity = PLAIN_STRENGTH, sound }) => ({
    control: {
      instruct: `${WHO[voice]}, ${emotion === undefined ? "natural, calm voice" : HOW[emotion][intensity - 1]}`,
      ...(sound === "laugh" || emotion === "laughing" ? { before: "[laughing] " } : {}),
    },
    ...(sound === undefined || sound === "laugh" ? {} : { missing: sound }),
  }),
};

export default defineProvider<"tts", { check: string }>({
  meta: {
    id: "mlx/voxcpm2", stage: "tts", backend: "mlx",
    // 5.8 GB at its peak on a line said right, with the sidecar's cap on MLX's cache, and whisper-large-v3-turbo (1.6 GB).
    ramGB: 8, heavy: true, costPerUnit: 0, quality: 0.85, version: "1.0.0",
  },
  params: z.strictObject({ /** The whisper that hears whether the words were said. */ check: z.string().default("mlx-community/whisper-large-v3-turbo") }),
  weights: (params) => [params.check],
  isAvailable: () => actedAvailable(acting),
  async *run(units, params, ctx) { yield* speakActed(acting, units, params.check, ctx); },
});
