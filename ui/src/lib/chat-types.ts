import type { Attachment } from "@/components/composer";
import type { EditOp } from "@/lib/edit-types";
import type { OpAbout, RecipeOp } from "@/lib/recipe-types";

/** What the server answers. A message carries a reference, never a copy of state. */
export type Reply =
  | { kind: "run"; runId: string; topic?: string; shape?: string; pictures?: string; animate?: string;
      /** Asked for with the clips, and the cutter's once they are joined. */
      then?: string }
  | { kind: "staged"; nodes: Array<{ id: string; op: EditOp }>; head: string;
      described: string[]; turnId?: string }
  | { kind: "frames"; runId: string }
  | { kind: "shots"; runId: string }
  | { kind: "head"; head: string | null }
  | { kind: "explain"; runId: string }
  | { kind: "check"; runId: string }
  | { kind: "needs-model"; instruction: string; hint: string }
  | { kind: "ask"; question: string; turnId?: string }
  | { kind: "thinking"; turnId: string; /** Where its edit left the film, once it staged one. */ head?: string }
  /** A recipe change (ADR 0045), by the hand or the chat; and a run waiting for a yes to its Colab units. */
  | { kind: "recipe"; base: string; ops?: RecipeOp[]; described: string[]; about?: OpAbout[]; units?: number; by: string; next?: string }
  | { kind: "estimate"; says: string; units: number; minutes: number; text: string }
  /** Who speaks as whom, changed (ADR 0051), with the voice to hear. */
  | { kind: "cast"; says: string; voice: string; style: string }
  /** An episode, changed or looked at (ADR 0056). */
  | { kind: "episode"; id: string; says: string }
  | { kind: "refused"; reason?: string; /** What a tool said, when it was a tool that refused. */ error?: string }
  | { kind: "ignored" };

/**
 * One turn in the stream. `you` is what was typed; the rest is what came back.
 *
 * Files travel with the message that used them. They were left in the composer
 * after sending, which reads as "still waiting to be attached" — and here it is
 * worse than cosmetic: the files sent with a message are the images that run was
 * made from, so the message is the only honest record of what produced the video.
 */
export type Turn =
  | { role: "you"; text: string; attachments?: ReadonlyArray<Attachment>; /** When, once the server has it. */ at?: number | undefined }
  | { role: "studio"; reply: Reply };
