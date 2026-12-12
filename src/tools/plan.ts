import { z } from "zod";
import { defineTool } from "@core/tool.ts";

/**
 * Say the steps before taking them (plan 07 §4.5).
 *
 * A tool rather than a field so a plan is a `tool_calls` row and a stream event with
 * no new table. Names from a closed list, at most five: a free-text plan from a 7B is
 * a paragraph nothing can check, and a list of verbs is one a reader can hold the
 * turn against afterwards. Read-only — saying a plan changes nothing.
 */
export const STEPS = ["read", "check", "edit", "look", "render"] as const;

export default defineTool({
  meta: {
    name: "plan",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "Name the steps you will take, in order, before taking them (at most five).",
  },
  input: z.strictObject({
    steps: z.array(z.enum(STEPS)).min(1).max(5).describe("The steps, in order."),
  }),
  output: z.strictObject({ steps: z.array(z.enum(STEPS)) }),
  run: ({ steps }) => ({ steps }),
});
