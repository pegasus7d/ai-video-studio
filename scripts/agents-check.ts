#!/usr/bin/env bun
import { checkAgents } from "@scripts/agents.ts";

/**
 * The twelfth gate. An instruction is source code; this is its typecheck.
 */
const problems = checkAgents("agents");
if (problems.length > 0) {
  for (const p of problems) process.stderr.write(`  ${p}\n`);
  process.stderr.write(`\n${problems.length} problem(s) in agents/\n`);
  process.exit(1);
}
process.stdout.write("agents ok\n");
