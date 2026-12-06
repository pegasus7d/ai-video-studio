import { asc, eq, and } from "drizzle-orm";
import type { Db } from "@core/db/client.ts";
import { llmCalls, type LlmCall } from "@core/db/schema.ts";
import { hashBytes } from "@core/hash.ts";

/**
 * What the models were asked, and what they said.
 *
 * Split from `manifest.ts` at the 200-line budget, on a seam worth having: the
 * manifest records what EXISTS — artifacts, their lineage, whether a re-run can
 * skip them. This records what was SAID on the way to making them. ADR 0010 says
 * the trace is the manifest, and both halves are that trace, but only one of them
 * decides whether work is reused.
 */
/**
 * The hashes are computed HERE, from the text in the row, rather than accepted
 * from the caller — a hash that can disagree with the text beside it is worse than
 * no hash, because it looks authoritative.
 */
export function putLlmCall(
  db: Db, row: Omit<LlmCall, "instructionHash" | "promptHash">,
): void {
  const withHashes = {
    ...row,
    instructionHash: row.system === null || row.system === undefined
      ? null
      : hashBytes(row.system),
    promptHash: hashBytes(`${row.system ?? ""}\u0000${row.prompt}`),
  };
  db.insert(llmCalls).values(withHashes).onConflictDoNothing().run();
}

/** Every LLM exchange in a run, in the order they were made. */
export function llmCallsFor(db: Db, runId: string, unitId?: string): LlmCall[] {
  const where = unitId === undefined
    ? eq(llmCalls.runId, runId)
    : and(eq(llmCalls.runId, runId), eq(llmCalls.unitId, unitId));
  return db.select().from(llmCalls).where(where).orderBy(asc(llmCalls.seq)).all();
}
