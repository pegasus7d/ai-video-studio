import { z } from "zod";
import { defineTool } from "@core/tool.ts";

/**
 * Make a new film from a topic.
 *
 * The brief travels as values, not as a command line: how many images, how long, and
 * whether it moves. The caller turns that into a process, so the server and the CLI
 * can start work differently without this tool knowing either of them.
 *
 * It costs minutes, so it draws on the budget. Nothing asks permission — the run is
 * one `undo` and a re-render away from undone — but a director that has spent its
 * budget cannot start a fifth film while you are asleep.
 */
export default defineTool({
  meta: {
    name: "generate",
    mutates: true,
    costs: "minutes",
    // Not offered to a local director. A topic is free-form text, and an agent that
    // can invent one can start a forty-minute render about something nobody asked
    // for. The chat calls this directly, with a topic parsed from a real sentence.
    local: false,
    summary: "Make a new film about a topic. Costs real minutes of GPU.",
  },
  input: z.strictObject({
    topic: z.string().min(1).describe("What the film is about, in the person's words."),
    minutes: z.number().positive().max(30).optional()
      .describe("Spoken length. 0.5 is a thirty-second reel."),
    images: z.number().int().positive().max(40).optional()
      .describe("How many shots; one generated image each."),
    animated: z.boolean().default(false)
      .describe("Motion over the stills, rendered in a browser, rather than hard cuts."),
    animate: z.enum(["off", "hero", "all"]).optional()
      .describe("Image-to-video: hero is the opening shot, all every shot, off none. Unset: the profile's."),
    captions: z.enum(["on", "off"]).optional()
      .describe("Whether the spoken words are drawn on the picture. Unset: the profile's, which is off."),
    sources: z.string().optional()
      .describe("Reference notes. Without them a local model invents history."),
    language: z.string().regex(/^[a-z]{2}$/u, "an ISO 639-1 code, e.g. hi").optional()
      .describe("The film's language, ISO 639-1. Unset: the profile's."),
    narration: z.string().min(1).optional()
      .describe("The person's own narration, spoken word for word; no script is written."),
  }),
  output: z.strictObject({ runId: z.string() }),
  run: async ({ topic, minutes, images, animated, animate, captions, sources, language, narration }, ctx) => {
    if (ctx.spawn === undefined) throw new Error("this caller cannot start runs");
    const runId = await ctx.spawn({
      kind: "generate",
      topic,
      profileId: animated ? "fast-animated" : "hybrid-fast",
      formatId: "auto",
      ...(minutes === undefined ? {} : { minutes }),
      ...(images === undefined ? {} : { images }),
      ...(animate === undefined ? {} : { animate }),
      ...(captions === undefined ? {} : { captions }),
      ...(sources === undefined ? {} : { sources }),
      ...(language === undefined ? {} : { language }),
      ...(narration === undefined ? {} : { narration }),
    });
    return { runId };
  },
});
