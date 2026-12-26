import { z } from "zod";
import { Direction, directionPrompt } from "@core/direction.ts";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { GESTURES, Gesture } from "@core/timeline-character.ts";
import { chat, evict, isUp, NUM_PREDICT, tuned, type JsonSchema } from "@shared/ollama.ts";
import { splitIntoBeats } from "@stages/beats/split.ts";
import { withoutNarrator } from "@shared/narrator-text.ts";
import { alignPrompts, animalStory } from "@shared/image-prompt-check.ts";
import "@stages/beats/schema.ts";

/**
 * Splits the script into beats AND writes an image prompt for each: a sentence is not a
 * picture, and a diffusion model given raw narration draws something arbitrary.
 */
const SHOT_DESIGNER = loadPack("agents", "shot-designer");
const ANIMALS_ONLY = ", framed like a wildlife documentary"; // said positively: FLUX draws what a prompt names
const TOKENS_A_BEAT = 250; // a line echoed back plus its description; Devanagari costs qwen several tokens a word

/**
 * The pack's system half, with or without the no-faces clause.
 *
 * The text lives in the pack's `snippets`, the choice lives here. A template with
 * conditionals is code nothing tests; a prompt in a string literal is not
 * reviewable and is invisible to `artifactId`. This is the seam between them.
 */
export const shotDesignerSystem = (avoidFaces: boolean, subject: string, gestures = false, era = "", animals = false, language = "en"): string =>
  compose(SHOT_DESIGNER.template, {
    run: {
      subject,
      facesRule: animals ? SHOT_DESIGNER.snippets["noPeople"] ?? "" : avoidFaces ? SHOT_DESIGNER.snippets["noFaces"] ?? "" : "",
      gestureRule: gestures ? SHOT_DESIGNER.snippets["gestures"] ?? "" : "",
      languageRule: language === "en" || language === "" ? "" : SHOT_DESIGNER.snippets["english"] ?? "",
      periodRule: era.trim() === "" ? "" : (SHOT_DESIGNER.snippets["period"] ?? "").replace("{era}", era.trim()),
    },
    turn: { task: "" },
  }).system;

/** One line's description; with a drawn narrator, also a gesture from the closed list. */
const lineSchema = (gestures: boolean, withText: boolean): JsonSchema => ({
  type: "object",
  properties: {
    ...(withText ? { text: { type: "string", description: "The narration sentence, unchanged." } } : {}),
    imagePrompt: {
      type: "string",
      description:
        "What the viewer SEES during this line: subject, setting, light, framing. " +
        "No names, no text, no speech, no abstractions.",
    },
    ...(gestures ? { gesture: { type: "string", enum: [...GESTURES, "none"] } } : {}),
  },
  required: [...(withText ? ["text"] : []), "imagePrompt", ...(gestures ? ["gesture"] : [])],
});

/** The reply's shape: one description per numbered line. */
export const beatsSchema = (gestures: boolean): JsonSchema => ({
  type: "object",
  properties: { beats: { type: "array", items: lineSchema(gestures, true) } },
  required: ["beats"],
});

/** A reply item as the aligner sees it: a description string, the rest untouched. */
type Item = { imagePrompt: string; gesture?: unknown };
/** A repair reply that is not JSON costs its line the description, not the film. */
const parseItem = (raw: string): Item | undefined => {
  try { return itemOf(JSON.parse(raw)); } catch { return undefined; }
};
const itemOf = (value: unknown): Item | undefined => {
  const v = value as { imagePrompt?: unknown; gesture?: unknown } | undefined;
  // The narrator is drawn over the picture, never in it.
  return typeof v?.imagePrompt === "string" ? { imagePrompt: withoutNarrator(v.imagePrompt.trim()), gesture: v.gesture } : undefined;
};

/** A model's gesture, if it is one the rig knows; "none", a typo or a number is no gesture. */
export const gestureOf = (value: unknown): Gesture | undefined => {
  const g = Gesture.safeParse(value);
  return g.success ? g.data : undefined;
};

/** The model the last run actually used, so unload() can release the right one. */
let loaded: string | undefined;

export default defineProvider<"beats", {
  beats: number;
  model: string; style: string; temperature: number; avoidFaces: boolean; gestures: boolean; era: string;
}>({
  meta: {
    id: "ollama/qwen-beats", stage: "beats", backend: "ollama",
    ramGB: 4.8, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.11.0", // 1.11.0: the pack's temperature, qwen's own sampling, the schema in the prompt; an animal story's pictures say what is there, not "no people". 1.10.0: a non-English run is told to write every picture prompt in English (Hindi lines drew Chinese prompts, run_mxls02zu). 1.9.0: an animal story gets no people — the rule, ", no people" on every prompt, a person in a reply asked again. 1.8.0: an image prompt not in English is asked again; the danda ends a line (ADR 0032). 1.7.0: count check + per-line repair, one-photograph check, never the narration as a picture. 1.6.0: records the appended style. 1.5.0: never ask a picture for labels. 1.4.0: generic wording, period rule only with an era, no narrator in imagePrompt; long beats split. 1.3.0: gestures
  },
  params: z.strictObject({
    model: z.string().default("qwen2.5:7b-instruct"),
    /**
     * Appended to every image prompt so a run looks like one film, not twelve.
     *
     * The default comes from `Direction`, which is the one place the look is
     * written down. Two copies of a style string is how a profile and a provider
     * start disagreeing about what a film looks like.
     */
    style: z.string().default(directionPrompt(Direction.parse({}))),
    temperature: z.number().min(0).max(2).default(SHOT_DESIGNER.model.temperature),
    /**
     * How many beats to end up with; 0 means one a sentence.
     *
     * A beat is one image, so this is how many images the video has — and how
     * long a render takes: three images is four minutes of FLUX, fourteen is nineteen.
     */
    beats: z.number().int().min(0).default(0),
    /**
     * Keep invented faces out of generated shots.
     *
     * FLUX cannot be asked for a specific person, so fourteen shots of "a young man"
     * are fourteen different men — a continuity error in a film about one person.
     * On by default; off for a run that supplies a portrait for every beat.
     */
    avoidFaces: z.boolean().default(true),
    /** A gesture name per line, for a film with a drawn narrator (plan 07 §4.3). Off: the call is byte-identical. */
    gestures: z.boolean().default(false),
    /** The brief's period (`applyEra`); empty sends no period rule at all. */
    era: z.string().default(""),
  }),
  /** The pack's hash: editing agents/shot-designer/ must invalidate its beats. */
  identity() {
    return { pack: SHOT_DESIGNER.hash };
  },

  async isAvailable() {
    return (await isUp())
      ? { ok: true }
      : { ok: false, reason: "ollama is not responding — start it with `ollama serve`" };
  },
  async unload() {
    // Evict what was actually loaded: `unload()` takes no params, and a hardcoded name
    // would leave a switched-in model resident — the OOM ADR 0006 exists to prevent.
    if (loaded !== undefined) await evict(loaded);
  },

  async *run(units, params, ctx) {
    loaded = params.model;
    for (const unit of units) {
      try {
        // Split deterministically: resume matches units by id, and a model's own split
        // wobbles between runs, silently re-running every downstream stage.
        const sentences = splitIntoBeats(unit.input.body, { beats: params.beats });
        if (sentences.length === 0) {
          yield { unitId: unit.unitId, ok: false, error: "no sentences in body" };
          continue;
        }

        const animals = animalStory(ctx.request.topic);
        const system = shotDesignerSystem(params.avoidFaces, ctx.request.topic, params.gestures, params.era, animals, ctx.request.language);
        ctx.report(unit.unitId, `writing image prompts for ${sentences.length} beats${animals ? " (an animal story: no people)" : ""}`);
        const numbered = sentences.map((b, i) => `${i + 1}. ${b.text}`).join("\n");
        const raw = await chat(tuned({
          model: params.model, temperature: params.temperature, signal: ctx.signal,
          numPredict: Math.max(NUM_PREDICT, sentences.length * TOKENS_A_BEAT),
          schema: beatsSchema(params.gestures), purpose: "beats",
          onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
          // The instruction lives in agents/shot-designer/AGENT.md.
          system,
          prompt:
            `For each numbered line below, describe the single image shown while it is ` +
            `spoken. Return the line unchanged as "text" and the shot as "imagePrompt".\n\n${numbered}`,
        }));

        const parsed = JSON.parse(raw) as { beats?: unknown[] };
        const reply = (Array.isArray(parsed.beats) ? parsed.beats : []).map(itemOf);

        // Never paired by position on a count mismatch, and never the narration as a
        // picture (quality plan 2, section 0): a line is asked again on its own.
        const aligned = await alignPrompts(sentences.map((b) => b.text), reply, async (i, reason) => parseItem(await chat(tuned({
          model: params.model, temperature: params.temperature, signal: ctx.signal,
          schema: lineSchema(params.gestures, false), purpose: "beats:repair",
          onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
          system,
          prompt: `The whole narration, for context:\n${numbered}\n\n` +
            (reason === undefined ? "" : `The last description was rejected: ${reason}.\n`) +
            `Describe the picture for line ${i + 1}: "${sentences[i]?.text ?? ""}"`,
        }))), { animals });

        const beats = sentences.map((b, i) => {
          const { item, repaired } = aligned[i] ?? { item: undefined };
          if (repaired !== undefined) ctx.report(unit.unitId, `line ${i + 1}: asked again (${repaired})${item === undefined ? " — no usable description, a photograph of the topic instead" : ""}`);
          const visual = item?.imagePrompt ?? `a single photograph of ${ctx.request.topic}`;
          const gesture = params.gestures ? gestureOf(item?.gesture) : undefined;
          return {
            index: b.index, text: b.text, imagePrompt: `${visual}${animals ? ANIMALS_ONLY : ""}. ${params.style}`, style: params.style,
            ...(gesture === undefined ? {} : { gesture }), ...(item === undefined ? { fallback: true as const } : {}),
          };
        });

        yield { unitId: unit.unitId, ok: true, paths: [], out: { beats } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
