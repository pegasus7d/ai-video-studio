/**
 * Mirrors the editor's HTTP shapes. Duplicated rather than imported from `src/core`
 * because the UI is a separate package with its own tsconfig, and these are small
 * and ours — a drift surfaces as a type error in the one file that reads them.
 */
export type EditOp =
  | { op: "retime"; shot: string; seconds: number }
  | { op: "cut"; shot: string }
  | { op: "caption"; shot: string; ordinal: number; was: string; text: string }
  | { op: "motion"; shot: string; preset: "still" | "zoomIn" | "zoomOut" | "panLeft" | "panRight"; push?: number }
  | { op: "level"; shot: string; gainDb: number };

export interface ShotFacts {
  id: string;
  startMs: number;
  durationMs: number;
  cues: string[];
}

export interface GraphNode {
  id: string;
  parent: string | null;
  instruction: string;
  op: EditOp;
}

export interface EditGraphView {
  nodes: GraphNode[];
  branchPoints: string[];
}

/** What `POST /runs/:id/edits` answers: committed nodes, or a request for the model. */
export type StageResult =
  | { nodes: Array<{ id: string; op: EditOp }>; head: string; instruction: string; evidence: string }
  | { needsModel: true; instruction: string };
