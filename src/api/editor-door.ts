/**
 * Whether a sentence the router could not parse should reach the editor agent.
 *
 * The router handles what it can deterministically; everything else arrives as
 * `needs-model`. This is the ONLY place a local model is asked to decide anything in
 * this product — in the conversation, never in the render path (ADR 0016). A render
 * stays a pure function of hashed inputs; the agent changes an input and the pipeline
 * does not know the difference.
 *
 * Each condition is here because of something that went wrong, not for tidiness.
 */
export interface DoorInput {
  readonly hasRun: boolean;
  readonly busy: boolean;
  /** From the profile. Absent means the feature is off for this project. */
  readonly director?: string | undefined;
}

export interface DoorDecision {
  readonly run: boolean;
  readonly director?: string;
  /** Said to the person when it does not run. Never just "cannot". */
  readonly why?: string;
}

export function shouldDirect(input: DoorInput): DoorDecision {
  if (!input.hasRun) {
    return {
      run: false,
      why: "There is no video to edit yet — make one first, then say what to change.",
    };
  }
  if (input.director === undefined || input.director === "") {
    return {
      run: false,
      why:
        "No director is configured for this profile, so I can only act on instructions " +
        "I can read exactly — like \"make shot 2 seven seconds\".",
    };
  }
  if (input.busy) {
    // Not politeness. qwen is 4.8 GB and a render is already holding eleven; two
    // heavy models on a fanless 16 GB machine is the swap thrash that spent an
    // evening producing nothing.
    return {
      run: false,
      why:
        "A render is going, and thinking about an edit needs the same memory it is " +
        "using. Ask again when it finishes, or say the change exactly and I will stage it.",
    };
  }
  return { run: true, director: input.director };
}
