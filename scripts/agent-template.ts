/**
 * A new agent, as a folder.
 *
 * The openness this design was asked for, with a precise pass condition: adding an
 * agent is one directory under `agents/`, and nothing under `src/` changes. Both
 * reference products work this way — OpenMotion discovers 158 skills at run time,
 * HyperFrames reads a folder — and the alternative, a registry someone must remember
 * to edit, is what makes a plugin system a lie.
 *
 * The template is deliberately a real, working pack rather than a stub with holes:
 * a generated thing that does not run is a thing whose first act is to be debugged.
 */
export interface AgentSpec {
  readonly id: string;
  readonly role: "director" | "stage";
  readonly tools: ReadonlyArray<string>;
}

export function agentPack(spec: AgentSpec): string {
  const isDirector = spec.role === "director";
  const toolLines = spec.tools.length === 0
    ? "(no tools yet — add them to `tools:` and name what each is for here)"
    : spec.tools.map((t) => `\`${t}\` — say here what you use it for.`).join("\n");

  return [
    "---",
    `id: ${spec.id}`,
    `kind: ${spec.role}`,
    `description: TODO — one line, read by a host agent deciding whether to load this.`,
    `model: { id: "qwen2.5:7b-instruct", ramGB: 4.8, heavy: true, temperature: 0.2 }`,
    "variables:",
    '  request: { scope: turn, description: "what the person asked for, in their own words" }',
    '  catalogue: { scope: turn, description: "the film as it stands, one line a shot" }',
    "---",
    "# System",
    `TODO — who this agent is and what it may decide.`,
    "",
    "Write the rules of the system as things that cannot be argued with, and generate",
    "them from the code that enforces them where you can: an instruction that disagrees",
    "with its validator produces confident wrong answers nobody can explain.",
    "",
    "## What you can do",
    "",
    toolLines,
    "",
    "# User",
    "{{request}}",
    "",
    "The film:",
    "{{catalogue}}",
    ...(isDirector
      ? [
        "",
        "# Host",
        "Every tool is reached the same way:",
        "",
        "    avs tool <name> --json '<arguments>'",
        "    avs tools --json          # every tool, with its input schema",
        "",
        "Stop before anything that costs minutes and show the person what you staged.",
      ]
      : []),
    "",
  ].join("\n");
}
