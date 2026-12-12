import { z } from "zod";
import { Direction, directionPrompt } from "@core/direction.ts";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { GESTURES, Gesture } from "@core/timeline-character.ts";
import { chat, evict, isUp, type JsonSchema } from "@shared/ollama.ts";
import { splitIntoBeats } from "@stages/beats/split.ts";
import { withoutNarrator } from "@shared/narrator-text.ts";
import "@stages/beats/schema.ts";

/**
 * Splits the script into beats AND writes an image prompt for each.
 *
 * The image stage sends `beat.imagePrompt ?? beat.text`, and nothing ever set
 * imagePrompt — so FLUX received raw narration. "He has no friends or family who
 * remember who he is" is a sentence, not a picture: a diffusion model given it produces
 * something arbitrary. A beat needs a VISUAL description, which is a different sentence
 * about the same moment.
 */
const SHOT_DESIGNER = loadPack("agents", "shot-designer");

/**
 * The pack's system half, with or without the no-faces clause.
 *
 * The text lives in the pack's `snippets`, the choice lives here. A template with
 * conditionals is code nothing tests; a prompt in a string literal is not
 * reviewable and is invisible to `artifactId`. This is the seam between them.
 */
export const shotDesignerSystem = (avoidFaces: boolean, subject: string, gestures = false, era = ""): string =>
  compose(SHOT_DESIGNER.template, {
    run: {
      subject,
      facesRule: avoidFaces ? SHOT_DESIGNER.snippets["noFaces"] ?? "" : "",
      gestureRule: gestures ? SHOT_DESIGNER.snippets["gestures"] ?? "" : "",
      periodRule: era.trim() === "" ? "" : (SHOT_DESIGNER.snippets["period"] ?? "").replace("{era}", era.trim()),
    },
    turn: { task: "" },
  }).system;

/** The reply's shape; with a drawn narrator, each line also names a gesture from the closed list. */
export const beatsSchema = (gestures: boolean): JsonSchema => ({
  type: "object",
  properties: {
    beats: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string", description: "The narration sentence, unchanged." },
          imagePrompt: {
            type: "string",
            description:
              "What the viewer SEES during this line: subject, setting, light, framing. " +
              "No names, no text, no speech, no abstractions.",
          },
          ...(gestures ? { gesture: { type: "string", enum: [...GESTURES, "none"] } } : {}),
        },
        required: gestures ? ["text", "imagePrompt", "gesture"] : ["text", "imagePrompt"],
      },
    },
  },
  required: ["beats"],
});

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
    ramGB: 4.8, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.6.0", // 1.6.0: records the appended style. 1.5.0: never ask a picture for labels. 1.4.0: generic wording, period rule only with an era, no narrator in imagePrompt; long beats split. 1.3.0: gestures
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
    temperature: z.number().min(0).max(2).default(0.6),
    /**
     * How many beats to end up with; 0 means one a sentence.
     *
     * A beat is one image, so this is how many images the video has — and how
     * long a render takes. Three images is four minutes of FLUX where fourteen
     * is nineteen, which is the difference between testing a change and waiting
     * for one.
     */
    beats: z.number().int().min(0).default(0),
    /**
     * Keep invented faces out of generated shots.
     *
     * FLUX cannot be asked for a specific person, so fourteen shots of "a young man"
     * are fourteen different men — a continuity error in a film about one person.
     * On by default; turn it off for a run that supplies a portrait for every beat.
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
    // Evict whatever was actually loaded, not a hardcoded name. `unload()` takes no
    // params by contract, so the model is remembered from the last run. Hardcoding it
    // meant that switching the `model` param would evict a model that was not loaded
    // and leave the real one resident — exactly the OOM ADR 0006 exists to prevent,
    // and it would have fired the first time a bigger model was tried.
    if (loaded !== undefined) await evict(loaded);
  },

  async *run(units, params, ctx) {
    loaded = params.model;
    for (const unit of units) {
      try {
        // Split deterministically first. Letting the model choose sentence boundaries
        // too would make the unit count wobble between runs, and resume matches units
        // by id — a wobbling split silently re-runs every downstream stage.
        const sentences = splitIntoBeats(unit.input.body, { beats: params.beats });
        if (sentences.length === 0) {
          yield { unitId: unit.unitId, ok: false, error: "no sentences in body" };
          continue;
        }

        ctx.report(unit.unitId, `writing image prompts for ${sentences.length} beats`);
        const raw = await chat({
          model: params.model,
          temperature: params.temperature,
          signal: ctx.signal,
          schema: beatsSchema(params.gestures),
          purpose: "beats",
          onCall: (call) => ctx.recordLlm({ unitId: unit.unitId, ...call }),
          // The instruction lives in agents/shot-designer/AGENT.md. `facesRule` is
          // the already-decided clause rather than a conditional in the template:
          // a template with logic is code that nothing tests, and this way the
          // rendered bytes are identical to what this provider always sent.
          system: shotDesignerSystem(params.avoidFaces, ctx.request.topic, params.gestures, params.era),
          prompt:
            `For each numbered line below, describe the single image shown while it is ` +
            `spoken. Return the line unchanged as "text" and the shot as "imagePrompt".\n\n` +
            sentences.map((b, i) => `${i + 1}. ${b.text}`).join("\n"),
        });

        const parsed = JSON.parse(raw) as { beats?: Array<{ text?: unknown; imagePrompt?: unknown; gesture?: unknown }> };
        const prompts = Array.isArray(parsed.beats) ? parsed.beats : [];

        // Pair by POSITION and keep our own sentence text: the model is asked to echo it
        // back, and a paraphrase there would desynchronise narration from captions.
        const beats = sentences.map((b, i) => {
          const raw = prompts[i]?.imagePrompt;
          // The narrator is drawn over the picture, never in it.
          const written = typeof raw === "string" ? withoutNarrator(raw.trim()) : "";
          const visual = written !== "" ? written : b.text;
          const gesture = params.gestures ? gestureOf(prompts[i]?.gesture) : undefined;
          return { index: b.index, text: b.text, imagePrompt: `${visual}. ${params.style}`, style: params.style, ...(gesture === undefined ? {} : { gesture }) };
        });

        yield { unitId: unit.unitId, ok: true, paths: [], out: { beats } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
