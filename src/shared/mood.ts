import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import { MUSIC_MOODS } from "@core/clip-ops.ts";
import { compose } from "@core/prompt.ts";
import type { RecordCall } from "@shared/era.ts";
import { chat } from "@shared/ollama.ts";

/** The only words that choose the music (ADR 0035): qwen picks one, and never writes a prompt. */
export const Mood = z.enum(MUSIC_MOODS);
export type Mood = z.infer<typeof Mood>;

/** What a mood asks of a music model. No lead melody, and even: a sparse piano swung 30 dB from second to second under the voice. */
const music = (caption: string, bpm: number, keyscale: string) =>
  ({ caption: `${caption}, instrumental background music, continuous sustained texture, steady even dynamics, no lead melody`, bpm, keyscale });

export const MOODS: Readonly<Record<Mood, ReturnType<typeof music>>> = {
  calm: music("calm ambient underscore, warm sustained synth pads, soft felt piano, gentle and spacious", 70, "C major"),
  inspiring: music("uplifting cinematic underscore, warm strings, light piano arpeggios, hopeful", 95, "D major"),
  tense: music("tense suspenseful underscore, low pulsing synth bass, dark string drones, restrained", 85, "D minor"),
  playful: music("playful light underscore, pizzicato strings, marimba, soft hand percussion, curious", 105, "G major"),
  epic: music("epic orchestral underscore, deep drums, low brass swells, wide strings, majestic", 90, "E minor"),
  sad: music("melancholic underscore, sustained cello pads, slow soft piano, mournful and tender", 60, "A minor"),
};

const PACK = loadPack("agents", "mood");
const SCHEMA: JsonSchema = {
  type: "object", properties: { mood: { type: "string", enum: [...Mood.options] } }, required: ["mood"],
};

/** The film's mood from its topic, or nothing: a run never dies for want of one. */
export async function moodFor(topic: string, onCall?: RecordCall): Promise<Mood | undefined> {
  if (topic.trim() === "") return undefined;
  try {
    const { system, user } = compose(PACK.template, { run: {}, turn: { topic } });
    const raw = await chat({
      model: PACK.model.id, temperature: PACK.model.temperature ?? 0, schema: SCHEMA, purpose: "mood",
      system, prompt: user, ...(onCall === undefined ? {} : { onCall }),
    });
    return Mood.safeParse((JSON.parse(raw) as { mood?: unknown }).mood).data;
  } catch {
    return undefined;
  }
}
