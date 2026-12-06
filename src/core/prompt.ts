import { z } from "zod";
import { hashBytes } from "@core/hash.ts";

/**
 * The prompt manager: a prompt is TWO things, and which is which is enforced.
 *
 * The **system instruction** is an agent's standing character and the rules it is
 * judged against. It may interpolate only `run`-scoped variables — things constant
 * across a run, like the language. It is what you compare between two runs.
 *
 * The **user message** is this turn's data: the topic, the shot catalogue, the
 * person's sentence, the answer that was just rejected. It interpolates
 * `turn`-scoped variables.
 *
 * The rule is not tidiness. Three rounds of the same experiment, the same model and
 * the same twenty sentences scored 30%, 15% and 85%; the only variable was the
 * instruction. An instruction with this turn's data baked into it cannot be
 * compared across runs, so the one question worth asking — "which instruction
 * produced this video?" — becomes unanswerable.
 */
export const VariableSpec = z.strictObject({
  scope: z.enum(["run", "turn"]),
  description: z.string().min(1),
});
export type VariableSpec = z.infer<typeof VariableSpec>;

export const PromptTemplate = z.strictObject({
  system: z.string().min(1),
  user: z.string().min(1),
  variables: z.record(z.string(), VariableSpec),
});
export type PromptTemplate = z.infer<typeof PromptTemplate>;

export interface ComposedPrompt {
  readonly system: string;
  readonly user: string;
  /** Of the rendered system text: which instruction produced this video. */
  readonly instructionHash: string;
  /** Of both rendered halves: the exact bytes that were sent. */
  readonly promptHash: string;
}

/** `{{name}}` and nothing else. A template with logic is code that nothing tests. */
const SLOT = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

function render(
  text: string, where: "system" | "user",
  spec: Readonly<Record<string, VariableSpec>>,
  values: Readonly<Record<string, string>>,
): string {
  return text.replace(SLOT, (_match, name: string) => {
    const declared = spec[name];
    if (declared === undefined) {
      throw new Error(
        `prompt: {{${name}}} in the ${where} half is not declared in variables — ` +
          "a pack must list what it needs, or nothing can check it before the call",
      );
    }
    if (where === "system" && declared.scope === "turn") {
      throw new Error(
        `prompt: {{${name}}} is turn-scoped and cannot appear in the system ` +
          "instruction — an instruction carrying this turn's data is a message, and " +
          "two runs' instructions could never be compared",
      );
    }
    const value = values[name];
    if (value === undefined) {
      throw new Error(
        `prompt: {{${name}}} was never supplied. Refusing to render it — a prompt ` +
          "containing the word undefined produces a plausible wrong answer and " +
          "nothing afterwards says why",
      );
    }
    return value;
  });
}

export function compose(
  template: PromptTemplate,
  vars: { run: Readonly<Record<string, string>>; turn: Readonly<Record<string, string>> },
): ComposedPrompt {
  // The user half may read run variables too: repeating a standing fact beside the
  // data is not a lie, it is just redundant.
  const system = render(template.system, "system", template.variables, vars.run);
  const user = render(template.user, "user", template.variables, { ...vars.run, ...vars.turn });
  return {
    system, user,
    instructionHash: hashBytes(system),
    promptHash: hashBytes(`${system}\u0000${user}`),
  };
}

/**
 * The same instruction, the data again, and what was wrong with the last answer.
 *
 * A local 7B returns `{"sections": []}` often enough that retrying is normal rather
 * than exceptional — this repo has it on record. A retry that does not show the
 * rejected answer and the reason is the same call again, and will fail the same way.
 */
export function composeRetry(
  prev: ComposedPrompt, rejected: string, issues: ReadonlyArray<string>,
): ComposedPrompt {
  const user = [
    prev.user,
    "",
    "Your previous answer was rejected:",
    rejected,
    "",
    ...issues.map((i) => `- ${i}`),
    "",
    "Answer again, fixing exactly that.",
  ].join("\n");
  return {
    system: prev.system, user,
    instructionHash: prev.instructionHash,
    promptHash: hashBytes(`${prev.system}\u0000${user}`),
  };
}
