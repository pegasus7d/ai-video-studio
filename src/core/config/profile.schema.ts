import { z } from "zod";

/**
 * Routing is data, not code (AGENTS.md). `route` maps a stage to an ordered provider
 * chain; Phase 0 takes the first entry, fallback chains arrive in Phase 1. `providers`
 * holds each provider's own params block, validated by that provider's `params` schema —
 * which is why this schema leaves the values unknown.
 */
/**
 * How much of a film is image-to-video (ADR 0027): `hero` the opening shot plus any shot
 * marked with the `animate` op, `all` every shot, `off` none. A mark wins over the level.
 */
export const AnimateLevel = z.enum(["off", "hero", "all"]);
export type AnimateLevel = z.infer<typeof AnimateLevel>;

/** Whether a film draws its captions. */
export const Captions = z.enum(["on", "off"]);
export type Captions = z.infer<typeof Captions>;

export const Profile = z.strictObject({
  id: z.string().min(1),
  route: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
  providers: z.record(z.string().min(1), z.record(z.string(), z.unknown())).default({}),
  /** A recipe's wires (ADR 0045): for a node named here, the nodes it reads, each filling one input of its stage (ADR 0049). A node not named reads the node named for each input. */
  wires: z.record(z.string().min(1), z.array(z.string().min(1))).optional(),
  /**
   * The nodes a recipe adds (ADR 0049), by id: a second Finish, a ComfyUI workflow between two steps. The node named for
   * each kind is not here: `route` is that. `settings` sit over the first tool's block in `providers`; `name` is what its card says.
   */
  nodes: z.record(z.string().min(1), z.strictObject({
    kind: z.string().min(1),
    tools: z.array(z.string().min(1)).min(1),
    settings: z.record(z.string(), z.unknown()).default({}),
    name: z.string().min(1).max(40).optional(),
  })).optional(),
  /**
   * The language of the finished video, as ISO 639-1.
   *
   * Belongs to the run rather than to one provider because three stages have to agree:
   * the script is written in a language, Kokoro speaks one, Whisper transcribes one.
   * Three independent settings is how they come apart — Whisper guessing per clip put
   * "more隐蔽的威胁" into a finished video's captions. A provider may still override it
   * in its own params block; this is the default they all see.
   */
  language: z.string().regex(/^[a-z]{2}$/u, "an ISO 639-1 code, e.g. en").default("en"),
  /**
   * The agent pack that turns a vague instruction into edits, if any.
   *
   * Absent means the feature is off for this project, which is the default: a local
   * model in the conversation is a choice, and a profile that says nothing should
   * behave exactly as it did before agents existed. Naming one here rather than
   * hard-coding it is also what makes "which model is good for this" answerable
   * later — the pack, and so the model, is config.
   *
   * `{ pack, model }` names the model too (plan 07 §4.5): a swap is a profile line
   * and a measured row, not an edit to a hashed pack. The string form is the pack
   * alone, with the pack's own model.
   */
  /** Owner decision: hero by default. Only matters where `video` routes a model. `--animate` overrides it. */
  animate: AnimateLevel.default("hero"),
  /** The spoken words drawn over the picture. Owner decision: only when asked for. "add captions" in the chat overrides it. */
  captions: Captions.default("off"),
  director: z.union([
    z.string().min(1).transform((pack) => ({ pack })),
    z.strictObject({ pack: z.string().min(1), model: z.string().min(1).optional() }),
  ]).optional(),
});
export type Profile = z.infer<typeof Profile>;

export const Format = z.strictObject({
  id: z.string().min(1),
  canvas: z.strictObject({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
  }),
  container: z.string().default("mp4"),
});
export type Format = z.infer<typeof Format>;
