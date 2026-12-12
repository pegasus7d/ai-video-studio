import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { threadIdFrom } from "@core/chat-link.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import { gatherChat } from "@api/chat-debug.ts";
import { renderChat } from "@cli/chat-report.ts";

/**
 * `avs chat <link | thr_id> [--json]` — debug one chat. Read-only. Gathering is
 * `api/chat-debug.ts` (shared with GET /api/threads/:id/debug); reading is `chat-report.ts`.
 */
export async function chatCommand(arg: string | undefined, json: boolean): Promise<number> {
  const id = threadIdFrom(arg ?? "");
  if (id === undefined) {
    process.stderr.write("usage: avs chat <http://…/#/t/<thr_id> | thr_id> [--json]\n");
    return 2;
  }
  const facts = await gatherChat(createDb(join("artifacts", "manifest.db")), id, {
    runsRoot: "runs", stages: topoSort(allStages()).map((s) => s.kind),
  });
  if (facts === undefined) {
    process.stderr.write(`no chat ${id} in artifacts/manifest.db\n`);
    return 1;
  }
  process.stdout.write(json ? `${JSON.stringify(facts, null, 2)}\n` : renderChat(facts));
  return 0;
}
