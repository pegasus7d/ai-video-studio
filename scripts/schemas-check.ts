#!/usr/bin/env bun
import { unclaimed } from "@scripts/schemas.ts";

/**
 * The eleventh gate: every exported shape is claimed in `docs/SCHEMAS.md`.
 *
 * The registry exists so two people cannot both invent `Shot`. Nothing enforced
 * that, and it rotted exactly as its own text predicted. This is what stops it
 * happening a second time.
 */
const missing = unclaimed();
if (missing.length > 0) {
  process.stderr.write(
    `${missing.length} shape(s) not claimed in docs/SCHEMAS.md:\n` +
      missing.map((m) => `  ${m}\n`).join("") +
      "\nAdd a row naming the owning file and what it derives from. The point of the\n" +
      "registry is that the next person finds the owner instead of inventing a second\n" +
      "one — so write the row, do not delete the export.\n",
  );
  process.exit(1);
}
process.stdout.write(`schemas ok (${unclaimed().length === 0 ? "all claimed" : ""})\n`);
