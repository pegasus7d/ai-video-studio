import { routeIntent } from "@shared/intent.ts";
import { checkOp } from "@shared/edit-check.ts";
import { describeOp } from "@shared/describe-op.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { EditOp } from "@core/edits.ts";
import type { Shape } from "@shared/shape-intent.ts";
import type { AnimateLevel, Captions } from "@core/config/profile.schema.ts";

/**
 * One utterance in, one message out. Pure: no spawning, no database, no model.
 *
 * Separated from the route so the DECISION can be tested without a render. The
 * route's job is to gather the context and act on what this returns.
 *
 * The rule that keeps the stream honest: a message carries a REFERENCE, never a
 * copy of pipeline state. A `frames` message holds a runId, so what it renders is
 * the current truth of that run rather than a snapshot that silently goes stale.
 */
export interface ChatContext {
  readonly hasRun: boolean;
  readonly runId?: string;
  readonly shots: ReadonlyArray<ShotFacts>;
  /** The edit node the thread is standing on, if any. */
  readonly head?: string;
  /** Whether a render is already going. The Governor is per-process; only we can tell. */
  readonly busy: boolean;
  /** Whether the film draws its captions now. */
  readonly captions?: Captions;
  /** Joined clips: why captions would write nothing on them. */
  readonly uncaptioned?: string | undefined;
  /** Joined clips: a film that is somebody's footage, with no words of ours on it. */
  readonly footage?: boolean;
}

export type ChatMessage =
  | {
      kind: "generate"; topic: string; animated: boolean;
      minutes?: number; images?: number; format: Shape | "ask"; animate?: AnimateLevel;
      language?: string; narration?: string; captions?: Captions;
    }
  | { kind: "reshape"; runId: string; format: Shape }
  | { kind: "captions"; runId: string; show: Captions }
  | { kind: "staged"; ops: EditOp[]; described: string[] }
  | { kind: "render"; fromRun: string; atNode: string }
  | { kind: "frames"; runId: string }
  | { kind: "shots"; runId: string }
  | { kind: "undo" }
  | { kind: "explain"; runId: string }
  | { kind: "needs-model"; instruction: string; hint: string }
  | { kind: "check"; runId: string }
  | { kind: "refused"; reason: string }
  | { kind: "ignored" };

/** Anything naming a shot is an edit attempt, however it is phrased. */
const NAMES_A_SHOT = /\bshots?\s+\d+\b/iu;

const HINT =
  'Name a shot and a change — "make shot 2 seven seconds", "cut shot 4", ' +
  '"shot 6 zoom in". Anything vaguer needs the model, which is not wired up yet.';

export function replyTo(input: string, ctx: ChatContext): ChatMessage {
  const intent = routeIntent(input, { shots: ctx.shots, hasRun: ctx.hasRun });

  switch (intent.kind) {
    case "generate":
      // One render at a time. Three at once put this machine into swap, and the
      // Governor is per-process so nothing below the API can prevent it.
      return ctx.busy
        ? { kind: "refused", reason: "A render is already going; one at a time on this machine." }
        : {
            kind: "generate", topic: intent.topic, animated: intent.animated, format: intent.format,
            ...(intent.minutes === undefined ? {} : { minutes: intent.minutes }),
            ...(intent.images === undefined ? {} : { images: intent.images }),
            ...(intent.animate === undefined ? {} : { animate: intent.animate }),
            ...(intent.language === undefined ? {} : { language: intent.language }),
            ...(intent.narration === undefined ? {} : { narration: intent.narration }),
            ...(intent.captions === undefined ? {} : { captions: intent.captions }),
          };

    case "captions": {
      if (!ctx.hasRun || ctx.runId === undefined) return { kind: "refused", reason: "There is no video yet. Say “with captions” when you ask for one; without it, none are drawn." };
      if (ctx.footage === true && intent.show === "off" && ctx.captions !== "on") {
        return { kind: "refused", reason: "I wrote nothing over your joined clips. Text you see there is part of the picture in the clip itself, so I cannot take it out here." };
      }
      if (intent.show === "on" && ctx.uncaptioned !== undefined) return { kind: "refused", reason: ctx.uncaptioned };
      if (ctx.captions === intent.show) return { kind: "refused", reason: `Captions are already ${intent.show} in this video.` };
      return ctx.busy
        ? { kind: "refused", reason: "A render is already going; one at a time on this machine." }
        : { kind: "captions", runId: ctx.runId, show: intent.show };
    }

    case "edit": {
      const refusal = checkOp(intent.op, ctx.shots);
      // Staging costs nothing and is allowed mid-render: only rendering is expensive.
      return refusal === undefined
        ? { kind: "staged", ops: [intent.op], described: [describeOp(intent.op)] }
        : { kind: "refused", reason: refusal.message };
    }

    case "edits": {
      const refusal = intent.ops.map((op) => checkOp(op, ctx.shots)).find((r) => r !== undefined);
      return refusal === undefined
        ? { kind: "staged", ops: intent.ops, described: intent.ops.map(describeOp) }
        : { kind: "refused", reason: refusal.message };
    }

    case "render": {
      if (ctx.head === undefined || ctx.runId === undefined) {
        return { kind: "refused", reason: "There is nothing staged to render yet." };
      }
      return ctx.busy
        ? { kind: "refused", reason: "A render is already going; one at a time on this machine." }
        : { kind: "render", fromRun: ctx.runId, atNode: ctx.head };
    }

    case "reshape":
      if (ctx.runId === undefined) return { kind: "refused", reason: "There is no video to reshape yet." };
      return ctx.busy
        ? { kind: "refused", reason: "A render is already going; one at a time on this machine." }
        : { kind: "reshape", runId: ctx.runId, format: intent.format };

    case "frames":
      return ctx.runId === undefined
        ? { kind: "refused", reason: "No run to show frames from." }
        : { kind: "frames", runId: ctx.runId };

    case "shots":
      return ctx.runId === undefined
        ? { kind: "refused", reason: "No run to show shots from." }
        : { kind: "shots", runId: ctx.runId };

    case "undo":
      return { kind: "undo" };

    case "check":
      // A reference, like every other message: the card asks the server for the
      // findings, so a check read later reflects the film as it stands now
      // rather than as it stood when the words were typed.
      return ctx.runId === undefined
        ? { kind: "refused", reason: "There is no video to check yet." }
        : { kind: "check", runId: ctx.runId };

    case "explain":
      return ctx.runId === undefined
        ? { kind: "refused", reason: "No run to explain." }
        : { kind: "explain", runId: ctx.runId };

    case "unknown": {
      const text = input.trim();
      if (text === "") return { kind: "ignored" };
      // An edit with no video is not a model problem. Saying "try: make shot 2 seven
      // seconds" to someone who just typed exactly that is worse than saying nothing.
      if (!ctx.hasRun && NAMES_A_SHOT.test(text)) {
        return {
          kind: "refused",
          reason: "There is no video to edit yet — make one first, then say what to change.",
        };
      }
      return { kind: "needs-model", instruction: text, hint: HINT };
    }
  }
}
