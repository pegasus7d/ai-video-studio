/**
 * A stage agent's output, checked against the rules its own pack demands.
 *
 * The narrator's instruction says "No headings, no bullet points, no stage
 * directions, no meta commentary", and nothing verified any of it. Its pack hash
 * reaches `artifactId`, so editing that wording invalidates every script the old
 * wording produced — a change with real consequences and no number beside it.
 *
 * These are not judgements of prose, which is why they can be automated at all.
 * They are the pack's OWN prohibitions: a model told not to use bullet points either
 * did or did not. Anything needing taste stays a person's job, and saying so is the
 * difference between a measurement and a scoreboard.
 */
export interface Breach {
  readonly rule: string;
  /** The offending text, so a failure can be read rather than investigated. */
  readonly found: string;
}

interface Rule {
  readonly rule: string;
  readonly pattern: RegExp;
}

export const RULES: Readonly<Record<string, ReadonlyArray<Rule>>> = {
  narrator: [
    { rule: "no-headings", pattern: /^#{1,6}\s+\S.*$/mu },
    { rule: "no-bullets", pattern: /^\s*[-*•]\s+\S/mu },
    // A bracketed or parenthesised instruction is written to be read, not spoken.
    { rule: "no-stage-directions", pattern: /^\s*[[(][^\])]{1,40}[\])]/mu },
    { rule: "no-second-person", pattern: /\b(?:you|your|yours|you're)\b/iu },
    {
      rule: "no-meta",
      pattern:
        /\b(?:here is|here's|certainly|sure[,!]|of course[,!]|as requested|i(?:'ve| have) written|this (?:narration|script))\b/iu,
    },
  ],
  "shot-designer": [
    // Labels, diagrams and markings too: FLUX draws them as gibberish lettering ('why the sky is blue').
    { rule: "no-screen-text", pattern: /\b(?:title card|captions?|text (?:reading|that reads)|reading "|label(?:l?ed|s)|diagram\w*|charts?|rulers?|lettering|signage)\b/iu },
    { rule: "no-dialogue", pattern: /\b(?:says?|said|asks?|shouts?)\s+["“]/iu },
  ],
};

export function breaches(packId: string, text: string): Breach[] {
  const rules = RULES[packId];
  if (rules === undefined) return [];

  const found: Breach[] = [];
  for (const { rule, pattern } of rules) {
    const m = pattern.exec(text);
    if (m === null) continue;
    found.push({ rule, found: m[0].trim().slice(0, 60) });
  }
  return found;
}
