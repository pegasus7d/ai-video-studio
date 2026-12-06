/**
 * Separate a request from the notes pasted under it.
 *
 * Generating from the chat sent a topic and nothing else, so a local model wrote
 * history from memory — the failure `docs/experiments.md` records as the product
 * risk rather than a bug. Pasting notes under the request is how a person would
 * naturally supply them, and `sources.md` is where the pipeline already looks.
 */
export interface Split {
  readonly text: string;
  readonly sources?: string;
}

/** Indented or not, hyphen or asterisk. Pasted notes are rarely tidy. */
const BULLET = /^\s*[-*]\s+\S/u;

export function splitNotes(input: string): Split {
  const paragraphs = input.trim().split(/\n\s*\n/u);
  const first = paragraphs[0]?.trim() ?? "";
  if (paragraphs.length < 2) return { text: first };

  const rest = paragraphs.slice(1).join("\n\n").trim();
  // Only a bulleted block counts. Splitting on any blank line would silently
  // swallow half of what was asked — "make it feel urgent" is a request, not a fact.
  const lines = rest.split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0 || !lines.every((l) => BULLET.test(l))) return { text: first };

  return { text: first, sources: lines.map((l) => l.trim()).join("\n") };
}
