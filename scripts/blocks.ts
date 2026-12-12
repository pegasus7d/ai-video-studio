import { blockIds, BlockManifest, loadBlock } from "@core/block.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { PARTICLE_READS } from "@shared/bake/particles.ts";

/** The variables each bake reads besides the HTML (`src/shared/bake/`). */
const BAKE_READS: Record<string, ReadonlyArray<string>> = { particles: PARTICLE_READS };

/**
 * The gate for blocks (ADR 0022), the static half. A block is written by a person and
 * filled by a model, and the manifest is the only contract between them, so every
 * rule here is a way the two can silently disagree.
 *
 * Variables are read three ways and only three: `data-var="x"` (text the composition
 * fills, escaped), `p.x` and `p["x"]` in `mount`. Anything cleverer is a block this
 * check cannot see into — which is the point of keeping the contract small.
 */
const READS = [/data-var=["'](\w+)["']/gu, /\bp\.([a-zA-Z_]\w*)/gu, /\bp\[["'](\w+)["']\]/gu];

export function blockProblems(root: string): string[] {
  const problems: string[] = [];
  for (const id of blockIds(root)) {
    let manifest: BlockManifest;
    let html: string;
    try {
      ({ manifest, html } = loadBlock(root, id));
    } catch (err) {
      problems.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    // The page is the one the renderer builds around the block; a fragment has no
    // timeline of its own, and must not make one.
    for (const p of contractProblems(html)) if (!p.startsWith("no timeline registered")) problems.push(`${id}: ${p}`);
    if (/<script[^>]*\ssrc=/u.test(html)) problems.push(`${id}: loads a script. The runtime is the page's; a block brings only its own mount().`);
    if (/__timeline\(|__timelines/u.test(html)) problems.push(`${id}: makes or registers a timeline. mount() adds tweens to the one it is handed.`);
    if (!new RegExp(`__blocks\\[["']${id}["']\\]\\s*=`, "u").test(html)) {
      problems.push(`${id}: registers no mount() as window.__blocks["${id}"], so nothing can draw it.`);
    }
    if (!/<template>[\s\S]*<\/template>/u.test(html)) problems.push(`${id}: no <template>; the markup a block draws lives in one.`);

    const read = new Set([...READS.flatMap((re) => [...html.matchAll(re)].map((m) => m[1] as string)),
      ...(manifest.bake === undefined ? [] : BAKE_READS[manifest.bake] ?? [])]);
    const declared = new Set(Object.keys(manifest.variables));
    for (const name of read) {
      if (!declared.has(name)) problems.push(`${id}: reads "${name}", which block.yaml does not declare — no model can ever set it.`);
    }
    for (const name of declared) {
      if (!read.has(name)) problems.push(`${id}: "${name}" is declared and never read — a knob attached to nothing.`);
    }
  }
  return problems;
}
