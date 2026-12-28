import { parseFlags } from "@cli/flags.ts";
import { reviewCommand } from "@cli/review-command.ts";
import { compareCommand } from "@cli/compare-command.ts";
import { explainCommand } from "@cli/explain-command.ts";
import { timelineCommand } from "@cli/timeline-command.ts";
import { castCommand } from "@cli/cast-command.ts";
import { episodeCommand } from "@cli/episode-command.ts";
import { chatCommand } from "@cli/chat-command.ts";
import { filmDiffCommand } from "@cli/film-diff.ts";
import { shortsCommand } from "@cli/shorts-command.ts";
import { youtubeCommand } from "@cli/youtube-command.ts";
import { skillCommand, toolCommand, toolsCommand } from "@cli/tool-command.ts";

/**
 * The verbs a director uses: `tool`, `tools`, `skill`, `review`, `compare`, `diff`, `explain`, `timeline`, `chat`, `cast`, `episode`, `shorts`, `youtube`.
 *
 * Split from `index.ts` at the 200-line budget, and they belong together: each one
 * is a way to reach or brief the agent surface, where the rest of that file is the
 * pipeline's own commands. The entry point should read as a list of what this
 * program does, not as the implementation of a growing half of it.
 */
export async function agentVerb(
  command: string | undefined, tail: ReadonlyArray<string>, main: (argv: string[]) => Promise<number>,
): Promise<number | undefined> {
  if (command === "review") return reviewCommand(parseFlags([...tail]));
  if (command === "compare") return compareCommand(tail);
  if (command === "diff") return await filmDiffCommand(tail);
  if (command === "explain") return await explainCommand(parseFlags([...tail]));
  if (command === "chat") return await chatCommand(tail.find((a) => !a.startsWith("--")), tail.includes("--json"));
  if (command === "cast") {
    const said = await castCommand(tail);
    process.stdout.write(said.out);
    return said.code;
  }
  if (command === "episode") {
    const said = await episodeCommand(tail, { main });
    process.stdout.write(said.out);
    return said.code;
  }
  if (command === "shorts" || command === "youtube") {
    const said = await (command === "shorts" ? shortsCommand : youtubeCommand)(tail);
    process.stdout.write(said.out);
    return said.code;
  }
  if (command === "timeline") return timelineCommand(parseFlags([...tail]));
  if (command === "tools") return await toolsCommand(parseFlags([...tail]));
  if (command === "tool") return await toolCommand(tail[0] ?? undefined, parseFlags([...tail].slice(1)));
  if (command === "skill") return skillCommand(tail[0] ?? undefined);
  return undefined;
}
