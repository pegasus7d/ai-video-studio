import type { Answer } from "@core/agent-run.ts";
import { answerGrammar } from "@core/answer-grammar.ts";
import { decisionSchema, readAnswer } from "@core/decision.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import type { AnyTool } from "@core/tool.ts";
import { chat } from "@shared/ollama.ts";

/**
 * The adapter between a local model and the loop.
 *
 * Two jobs: constrain the answer with the schema built from the registry, and read
 * whatever comes back as an `Answer`. Everything else a model can get wrong is the
 * loop's problem by design — the loop already refuses a `done` that follows no
 * action, feeds refusals back, and stops on a budget.
 *
 * It must never throw. A throw here is a turn that produced nothing AND said
 * nothing, which is the one outcome a person cannot act on. A daemon that is down,
 * a reply that is prose instead of JSON, a timeout — all of them become `done`,
 * which the loop turns into a refusal naming what happened.
 */
export interface LocalModelOptions {
  readonly system: string;
  readonly tools: ReadonlyArray<AnyTool>;
  readonly model: string;
  readonly temperature?: number;
  /** Replaces the registry's decision schema: how an eval gives the tool away (E9.3). */
  readonly schema?: JsonSchema;
  /** Offer `look`: only a turn with a goal has something to measure (loop v2). */
  readonly look?: boolean;
  /** Ask for a leading one-sentence `why` (plan 07 S10; A/B'd as the `why` arm). */
  readonly why?: boolean;
  /** The longest one answer may take, loading the model included. */
  readonly maxMs?: number;
  /** Told why an answer never came: the loop itself only sees `done`. */
  readonly onError?: (err: unknown) => void;
  readonly onCall?: Parameters<typeof chat>[0]["onCall"];
}

export function localModel(opts: LocalModelOptions): (prompt: string) => Promise<Answer> {
  const schema = answerGrammar(
    opts.schema ?? decisionSchema(opts.tools, { look: opts.look === true, why: opts.why === true }), opts.tools);
  return async (prompt: string): Promise<Answer> => {
    try {
      const text = await chat({
        model: opts.model,
        system: opts.system,
        prompt,
        schema,
        // Low, not zero: a retry after a refusal that samples identically returns the
        // same refused answer, and the loop would spend its budget on one mistake.
        temperature: opts.temperature ?? 0.2,
        purpose: "direct",
        ...(opts.maxMs === undefined ? {} : { signal: AbortSignal.timeout(opts.maxMs) }),
        ...(opts.onCall === undefined ? {} : { onCall: opts.onCall }),
      });
      return readAnswer(JSON.parse(text));
    } catch (err) {
      opts.onError?.(err);
      return { done: true };
    }
  };
}
