import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { latestRun, } from "@core/manifest.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { diffInstructions } from "@cli/prompt-diff.ts";

/**
 * `avs diff-prompts --run <idA> --against <idB>`
 *
 * Which instruction produced this video, and did it change between these two runs?
 * Its own file rather than another branch in `index.ts`, which is at the 200-line
 * budget — and reading two runs out of the manifest is a different job from
 * starting one.
 */
export function diffPromptsCommand(flags: Record<string, string>): number {
  const db = createDb(join("artifacts", "manifest.db"));
  const a = flags["run"] ?? latestRun(db);
  const b = flags["against"];
  if (a === undefined || b === undefined) {
    process.stderr.write(
      "usage: avs diff-prompts --run <idA> --against <idB>\n" +
        "  --run defaults to the latest run.\n",
    );
    return 2;
  }
  process.stdout.write(diffInstructions(a, b, llmCallsFor(db, a), llmCallsFor(db, b)));
  return 0;
}
