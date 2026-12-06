import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/**
 * Order stages so every stage runs after its upstream. Upstream kinds that are not
 * registered are ignored rather than fatal — `video` and `upscale` route to `none` in
 * Phase 0 and the video ships without them (ADR 0014).
 */
export function topoSort(stages: ReadonlyArray<Stage<StageKind>>): ReadonlyArray<Stage<StageKind>> {
  const byKind = new Map(stages.map((s) => [s.kind as string, s]));
  const ordered: Stage<StageKind>[] = [];
  const state = new Map<string, "visiting" | "done">();

  const visit = (stage: Stage<StageKind>, trail: ReadonlyArray<string>): void => {
    const seen = state.get(stage.kind);
    if (seen === "done") return;
    if (seen === "visiting") {
      throw new Error(`stage cycle: ${[...trail, stage.kind].join(" -> ")}`);
    }
    state.set(stage.kind, "visiting");
    for (const up of stage.upstream) {
      const parent = byKind.get(up);
      if (parent !== undefined) visit(parent, [...trail, stage.kind]);
    }
    state.set(stage.kind, "done");
    ordered.push(stage);
  };

  for (const stage of stages) visit(stage, []);
  return ordered;
}
