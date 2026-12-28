import { z } from "zod";
import { defineTool } from "@core/tool.ts";
import { changeEpisode, EpisodeOp } from "@shared/episode-ops.ts";

/**
 * Change an episode's plan (ADR 0056), through the check the panel, the chat and `avs episode edit` use. All ops are kept or
 * none, and a refusal says why. Makes nothing: a changed scene is made again when somebody asks for it.
 */
export default defineTool({
  meta: {
    name: "edit_episode", mutates: true, costs: "ms",
    // ponytail: not offered to the local brain until a pack and an eval ask for it.
    local: false,
    summary: "Change an episode's plan: a scene, a shot's line, feeling, voice or picture, or add and remove them.",
  },
  input: z.strictObject({
    episode: z.string().min(1).describe("The episode's id."),
    ops: z.array(EpisodeOp).min(1).max(20).describe("The changes; read_episode says what the scenes and shots are."),
  }),
  output: z.strictObject({ described: z.array(z.string()) }),
  run: async ({ episode, ops }, ctx) => {
    const done = changeEpisode(episode, ops, ctx.episodesDir);
    if (!done.ok) throw new Error(done.message);
    return { described: done.described };
  },
});
