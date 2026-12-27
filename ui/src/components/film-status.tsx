import { FailedTurn } from "@/components/recipe-turn";
import { failedStep, statusLine } from "@/lib/steps";
import { openWorkflow } from "@/lib/workflow-open";
import type { RunView } from "@/lib/types";

/**
 * One plain line under a film (owner, 2026-12-27), in the Workflow panel's own words. The steps,
 * their tools and what each made are in that panel; a failed film offers to open it where it stopped.
 */
export function FilmStatus({ run, onFix }: { run: RunView; onFix?: (() => void) | undefined }) {
  if (run.status === "failed") {
    return <FailedTurn runId={run.runId} reason={run.reason} onFix={onFix} onSteps={() => openWorkflow(true, { runId: run.runId, step: failedStep(run) })} />;
  }
  return <p className="text-center text-sm text-muted-foreground">{statusLine(run)}</p>;
}
