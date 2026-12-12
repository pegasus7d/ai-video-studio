import type { JsonSchema } from "@core/json-schema.ts";
import { chat } from "@shared/ollama.ts";

/**
 * What period a film is set in, from its topic.
 *
 * The gap this closes was measured: "How a Roman aqueduct carried water" produced
 * men in modern hard hats, because the era lived in the topic and never reached the
 * image prompt. Setting it by hand fixed that film and left the next one to whoever
 * remembered.
 *
 * Most films have no period, and saying so is the important half. A documentary
 * about the deep sea given "Victorian" would be worse than one given nothing — a
 * wrong anchor is more damaging than a missing one, because every shot obeys it.
 */
const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    era: {
      type: "string",
      description:
        "The historical period and place this subject belongs to, as a short phrase " +
        'a painter would understand — "Roman imperial, first century", "Edwardian ' +
        'Britain". EMPTY STRING if the subject is modern, timeless, natural or ' +
        "abstract. Most subjects are empty.",
    },
  },
  required: ["era"],
};

/** A label, not prose. Anything longer is the model explaining instead of answering. */
const MAX_LEN = 60;
const NO_PERIOD = new Set(["none", "n/a", "present day", "present", "contemporary", "modern", "today"]);

export function readEra(raw: unknown): string {
  const era = (raw as { era?: unknown } | null)?.era;
  if (typeof era !== "string") return "";
  const t = era.trim();
  if (t.length > MAX_LEN) return "";
  return NO_PERIOD.has(t.toLowerCase()) ? "" : t;
}

/**
 * The recorder the CLI passes so this call lands in `llm_calls` like every other.
 *
 * It did not, at first. A call that decides every image in the film was invisible,
 * and `avs trace --llm` reported three calls for a run that made four — a lie you
 * can read, which is worse than a gap you cannot.
 */
export type RecordCall = (call: {
  purpose: string; model: string; system?: string;
  prompt: string; response: string; durationMs: number;
}) => void;

/** Asked of any video's subject — an explainer, a demo, a story — not only a history. */
export const ERA_SYSTEM =
  "You identify the historical period a video's subject belongs to, if it has one. " +
  "Answer with a short phrase or with an empty string. Most subjects are empty.";

export async function eraFor(
  topic: string, model: string, onCall?: RecordCall,
): Promise<string> {
  if (topic.trim() === "") return "";
  try {
    const text = await chat({
      ...(onCall === undefined ? {} : { onCall }),
      model,
      system: ERA_SYSTEM,
      prompt: `Subject: ${topic}`,
      schema: SCHEMA,
      temperature: 0,
      purpose: "era",
    });
    return readEra(JSON.parse(text));
  } catch {
    // No era is today's behaviour. A run that died because a nicety was unavailable
    // would be a worse trade than the thing it was buying.
    return "";
  }
}
