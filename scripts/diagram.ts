import { allStages, providersFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/**
 * The pipeline, drawn from the registry.
 *
 * Generated rather than drawn because three docs here drifted from reality in one
 * evening — the build order claimed finished work as owed, AGENTS.md omitted two
 * directories, and 01-architecture described a renderer swap that never happened.
 * A picture rots faster than prose: nobody re-reads a diagram to check it.
 *
 * This cannot drift, because it IS the registry. Edges come from each stage's own
 * `upstream`, nodes from `allStages()`, labels from `providersFor()`.
 */
export function pipelineDiagram(): string {
  const lines = ["flowchart LR"];

  for (const stage of allStages()) {
    const providers = [...providersFor(stage.kind as StageKind)]
      .sort((a, b) => a.meta.id.localeCompare(b.meta.id));

    // Heavy is called out because it is the binding constraint of the whole repo:
    // one such model resident at a time on 16 GB.
    const label = providers.length === 0
      ? "pure stage"
      : providers
          .map((p) => `${p.meta.id}${p.meta.heavy ? ` (heavy ${p.meta.ramGB}GB)` : ""}`)
          .join("<br/>");

    // Quoted: provider ids contain a slash, which Mermaid will not take bare.
    lines.push(`  ${stage.kind}["<b>${stage.kind}</b><br/>${label}"]`);
  }

  for (const stage of allStages()) {
    for (const from of stage.upstream ?? []) lines.push(`  ${from} --> ${stage.kind}`);
  }

  return lines.join("\n");
}
