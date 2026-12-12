/**
 * Every stage-agent output this pipeline has ever produced, against its pack's rules.
 *
 * The corpus is the manifest. There is no better one: it is what the model actually
 * wrote, on real topics, at the lengths people asked for — and unlike a hand-written
 * corpus it cannot drift away from the product.
 *
 * Run: bun run scripts/eval-packs.ts
 */
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { breaches, RULES } from "@core/pack-rules.ts";
import { llmCalls } from "@core/db/schema.ts";

/**
 * Only the purposes that produce NARRATION — prose a person will hear spoken.
 *
 * `outline` returns JSON and `critique` is deliberately a bulleted list of faults;
 * both use the narrator's pack, and both are different TASKS. The first version of
 * this file checked them anyway and reported the narrator at 73% with 27 "no-bullets"
 * breaches, every one of which was a critique doing exactly what it was asked to do.
 * That is the fifth time in one evening that a harness, not the thing it measured,
 * was the fault — so the mapping is by purpose, not by pack.
 */
const PACK_OF: Record<string, string> = {
  section: "narrator",
  revise: "narrator",
  ground: "narrator",
  beats: "shot-designer",
  "beats:repair": "shot-designer",
};

const db = createDb(join("artifacts", "manifest.db"));
const tally = new Map<string, { calls: number; breached: number; rules: Map<string, number> }>();
const examples: string[] = [];

// Straight from the table rather than per run: the corpus is every call ever made,
// and grouping by run would only make it slower and no more honest.
for (const call of db.select().from(llmCalls).all()) {
  {
    const pack = PACK_OF[call.purpose ?? ""] ?? undefined;
    if (pack === undefined || !(pack in RULES)) continue;

    const t = tally.get(pack) ?? { calls: 0, breached: 0, rules: new Map() };
    t.calls += 1;
    const found = breaches(pack, call.response ?? "");
    if (found.length > 0) {
      t.breached += 1;
      for (const b of found) {
        t.rules.set(b.rule, (t.rules.get(b.rule) ?? 0) + 1);
        if (examples.length < 8) examples.push(`  ${pack}/${b.rule}: ${b.found}`);
      }
    }
    tally.set(pack, t);
  }
}

if (tally.size === 0) {
  console.log("no recorded calls for any pack with rules");
} else {
  for (const [pack, t] of tally) {
    const clean = t.calls - t.breached;
    console.log(
      `\n${pack}: ${clean}/${t.calls} clean (${Math.round(100 * clean / t.calls)}%)`,
    );
    for (const [rule, n] of [...t.rules].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${String(n).padStart(4)}  ${rule}`);
    }
  }
}
if (examples.length > 0) {
  console.log("\nexamples:");
  for (const e of examples) console.log(e);
}
