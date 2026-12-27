import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "@core/db/client.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { artifactsUsedBy, stageRunsFor } from "@core/manifest.ts";
import { stageFor } from "@core/registry.ts";

/**
 * One node of one run (ADR 0045): what it made, from the manifest, which is the trace
 * (ADR 0010), and what it said while it ran, from `runs/<id>/run.log`.
 *
 * Two readers. The page takes the outputs: words, pictures, clips, sound. The chat takes the
 * rest through `read_node_log`, because the log is for whoever has to fix the film.
 */
interface Line { kind?: string; stage?: string; unitId?: string; message?: string; error?: string; status?: string }

const linesOf = (runId: string, runsDir: string): Line[] => {
  const file = join(runsDir, runId, "run.log");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").flatMap((l) => {
    const at = l.indexOf("{");
    try { return at === -1 ? [] : [JSON.parse(l.slice(at)) as Line]; } catch { return []; }
  });
};

/** The words in an output a person would read: a script's title and body, a beat's line. Paths and numbers are not words. */
function wordsIn(out: unknown, found: string[] = []): string[] {
  if (Array.isArray(out)) for (const v of out) wordsIn(v, found);
  else if (typeof out === "object" && out !== null) {
    for (const [k, v] of Object.entries(out)) {
      if (typeof v === "string" && (k === "title" || k === "body" || k === "text")) found.push(v);
      else wordsIn(v, found);
    }
  }
  return found;
}

export function nodeTrace(db: Db, runId: string, stage: string, runsDir = "runs") {
  const used = artifactsUsedBy(db, runId);
  const lines = linesOf(runId, runsDir).filter((l) => l.stage === stage);
  const notes = lines.filter((l) => l.kind === "stage:note").map((l) => l.message ?? "");
  const errors = lines.filter((l) => l.kind === "unit:error").map((l) => `${l.unitId ?? "-"}: ${l.error ?? ""}`);
  return {
    stage,
    summary: stageRunsFor(db, runId).find((r) => r.stage === stage),
    inputs: (stageFor(stage)?.upstream ?? []).map((from) => ({ from, units: used.filter((a) => a.stage === from).length })).filter((i) => i.units > 0),
    units: used.filter((a) => a.stage === stage).map((a) => ({
      unitId: a.unitId, providerId: a.providerId, providerVersion: a.providerVersion, status: a.status,
      durationMs: a.durationMs, reused: a.reused, paths: a.paths, words: wordsIn(a.out), out: a.out, error: a.error,
    })),
    calls: llmCallsFor(db, runId).filter((l) => l.stage === stage).map((l) => ({
      unitId: l.unitId, model: l.model, purpose: l.purpose, prompt: l.prompt, response: l.response, durationMs: l.durationMs,
    })),
    notes,
    // A tool that could not start says so in a note, and no unit ever errors.
    errors: errors.length > 0 ? errors : notes.filter((n) => n.startsWith("skipping ")).map((n) => `-: ${n.slice("skipping ".length)}`),
  };
}

/** The node a failed run stopped at: the last one its log speaks of. Undefined when the run did not fail. */
export function failedNode(runId: string, runsDir = "runs"): string | undefined {
  const lines = linesOf(runId, runsDir);
  if (!lines.some((l) => l.kind === "run:end" && l.status === "failed")) return undefined;
  return lines.findLast((l) => l.kind === "unit:error")?.stage ?? lines.findLast((l) => l.stage !== undefined)?.stage;
}
