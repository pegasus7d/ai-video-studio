import type { EditOp } from "@/lib/edit-types";

/** What the server answers. A message carries a reference, never a copy of state. */
export type Reply =
  | { kind: "run"; runId: string; topic?: string }
  | { kind: "staged"; nodes: Array<{ id: string; op: EditOp }>; head: string; described: string[] }
  | { kind: "frames"; runId: string }
  | { kind: "shots"; runId: string }
  | { kind: "head"; head: string | null }
  | { kind: "explain"; runId: string }
  | { kind: "needs-model"; instruction: string; hint: string }
  | { kind: "refused"; reason: string }
  | { kind: "ignored" };

/** One turn in the stream. `you` is what was typed; the rest is what came back. */
export type Turn =
  | { role: "you"; text: string }
  | { role: "studio"; reply: Reply };
