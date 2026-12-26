import { withoutNarrator } from "@shared/narrator-text.ts";

/** A reply item as the aligner sees it: a description string, the rest untouched. */
export type PromptItem = { imagePrompt: string; gesture?: unknown };
/** A repair reply that is not JSON costs its line the description, not the film. */
export const parseItem = (raw: string): PromptItem | undefined => {
  try { return itemOf(JSON.parse(raw)); } catch { return undefined; }
};
export const itemOf = (value: unknown): PromptItem | undefined => {
  const v = value as { imagePrompt?: unknown; gesture?: unknown } | undefined;
  // The narrator is drawn over the picture, never in it.
  return typeof v?.imagePrompt === "string" ? { imagePrompt: withoutNarrator(v.imagePrompt.trim()), gesture: v.gesture } : undefined;
};
