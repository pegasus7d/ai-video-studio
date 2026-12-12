#!/usr/bin/env bun
import { BLOCKS_DIR } from "@core/block.ts";
import { blockProblems } from "@scripts/blocks.ts";
import { blockRenderProblems } from "@scripts/blocks-render.ts";

/**
 * The gate for blocks (ADR 0022): every manifest parses and matches what its HTML
 * reads, and every block renders the same frames twice and draws something.
 * `--static` skips Chrome, for a quick look while writing one.
 */
const problems = blockProblems(BLOCKS_DIR);
if (problems.length === 0 && !process.argv.includes("--static")) problems.push(...await blockRenderProblems());
if (problems.length > 0) {
  for (const p of problems) process.stderr.write(`  ${p}\n`);
  process.stderr.write(`\n${problems.length} problem(s) in ${BLOCKS_DIR}/\n`);
  process.exit(1);
}
process.stdout.write("blocks ok\n");
