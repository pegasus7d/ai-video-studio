import { TOOLS } from "@generated/tools.ts";
import type { Tool } from "@core/tool.ts";

/**
 * The only module permitted to read the tools barrel, as `registry.ts` is for
 * providers (ADR 0003). A runtime glob would hide registration in behaviour rather
 * than in a diff, and would not survive `bun build --compile`.
 */
export type AnyTool = Tool<never, unknown>;

export const allTools = (): ReadonlyArray<AnyTool> => TOOLS;

/** `undefined`, never a throw: a model picking a name that no longer exists is a
 *  refusal it can read, not a crash in the loop that was calling it. */
export const toolNamed = (name: string): AnyTool | undefined =>
  TOOLS.find((t) => t.meta.name === name);
