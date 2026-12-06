import type { RunEvent } from "@pipeline/run.ts";

/**
 * What a run looks like in a terminal.
 *
 * Split out of `index.ts` when that file crossed the 200-line budget: deciding what
 * a human watching a render needs to see is a different job from wiring up the run,
 * and this is the file to change when the answer changes.
 */
export function report(e: RunEvent): void {
  if (e.kind === "stage:start") {
    process.stdout.write(
      `  ${e.stage.padEnd(8)} ${String(e.units).padStart(3)} to run, ${e.reused} reused  [${e.providerId}]\n`,
    );
  } else if (e.kind === "stage:skip") {
    process.stdout.write(`  ${e.stage.padEnd(8)} skipped (${e.reason})\n`);
  } else if (e.kind === "unit:error") {
    process.stderr.write(`    ! ${e.unitId}: ${e.error}\n`);
  } else if (e.kind === "stage:note") {
    // A model loading a 4 GB checkpoint says so on stderr. Dropping that leaves a long
    // render looking identical to a hung one, which is exactly how this was found.
    process.stderr.write(`    · ${e.message}\n`);
  }
}
