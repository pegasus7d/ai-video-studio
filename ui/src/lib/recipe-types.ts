/**
 * Mirrors src/core/recipe.ts and src/core/recipe-graph.ts (ADR 0045). Duplicated for the
 * reason `types.ts` is: the UI is its own package, and the shapes are small and ours.
 */
export type RecipeOp =
  | { op: "set"; provider: string; key: string; value: string | number | boolean }
  | { op: "tool"; node: string; tools: string[] }
  | { op: "off" | "on"; node: string }
  | { op: "wire" | "unwire"; from: string; to: string };

/** Kept beside a `set`: the node its tool works for, and what the setting was. */
export interface OpAbout { node?: string; was?: unknown }

export interface SettingSchema {
  type?: string;
  enum?: Array<string | number>;
  minimum?: number;
  maximum?: number;
}
export interface GraphSettings {
  provider: string;
  values: Record<string, unknown>;
  schema: { properties?: Record<string, SettingSchema> };
}
export interface RecipeNode {
  id: string;
  on: boolean;
  pure: boolean;
  tools: string[];
  offered: string[];
  settings: GraphSettings[];
  takes: string[];
}
export interface GraphWire { from: string; to: string; optional: boolean }
export interface RecipeGraph { id: string; nodes: RecipeNode[]; wires: GraphWire[] }
export interface RecipeView {
  base: string;
  edited: boolean;
  graph: RecipeGraph;
  estimate: { units: number; minutes: number; ask: boolean; says: string };
}

/** One node of one run, as `GET /api/runs/:id/trace` answers: what it made. The log is the chat's (`read_node_log`). */
export interface NodeTrace {
  stage: string;
  summary?: { providerId: string; planned: number; reused: number; produced: number; failed: number; durationMs: number };
  inputs: Array<{ from: string; units: number }>;
  units: Array<{ unitId: string; providerId: string; durationMs: number; reused: boolean; paths: string[]; words: string[] }>;
}
