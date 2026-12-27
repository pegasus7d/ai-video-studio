import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { EditOp, isClipOp, type NarratedOp } from "@core/edits.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { editId, putEditNode } from "@core/edit-store.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { describeOp, inNames } from "@shared/describe-op.ts";
import { checkClipOps, checkEffect, checkOp } from "@shared/edit-check.ts";
import { resolvedTracks } from "@shared/effects.ts";
import { artifactsUsedBy } from "@core/manifest.ts";

/**
 * Stage an edit against a film, validated before a row exists.
 *
 * The validation is the whole value. A refusal names the op and says why, so a
 * director can retry from it — round three of the ops eval turned on precisely that:
 * a model told *why* an op was refused is a different model from one handed nothing.
 *
 * At most three ops, by schema rather than by asking. Round one of that eval returned
 * ELEVEN for "make it punchier" — one per shot, none valid — because a sentence
 * requesting restraint is advice and a `max(3)` is a wall.
 *
 * Staging costs nothing and renders nothing: the rows are append-only and the head
 * only moves when something renders, so a wrong proposal is read and discarded.
 */
const ShotFact = z.strictObject({
  id: z.string(),
  startMs: z.number(),
  durationMs: z.number(),
  cues: z.array(z.string()),
});

export default defineTool({
  meta: {
    name: "propose_edit",
    mutates: true,
    costs: "ms",
    local: true,
    summary: "Stage up to three edit ops against a film; refused ops stage nothing.",
  },
  input: z.strictObject({
    run: z.string().min(1),
    facts: z.array(ShotFact)
      .describe("The shots as read_timeline reports them; empty for a footage film."),
    film: z.unknown().optional()
      .describe("A footage film's Timeline, as read_timeline reports it: what clip ops are checked against."),
    ops: z.array(EditOp).min(1).max(3)
      .describe("One to three ops. Picking the two shots that matter beats touching every shot."),
    instruction: z.string().min(1).describe("The person's own words, recorded with the ops."),
    head: z.string().optional().describe("Stage onto this node; omit to start from the root."),
  }),
  output: z.strictObject({
    nodes: z.array(z.strictObject({ id: z.string(), op: z.unknown() })),
    head: z.string(),
    described: z.array(z.string()),
    evidence: z.string(),
  }),
  run: ({ run, facts, film, ops, instruction, head }, ctx) => {
    // Every op is checked BEFORE any row is written: a half-applied proposal would
    // leave a history nobody asked for and an undo that steps through it.
    const clipOps = ops.filter(isClipOp);
    if (clipOps.length > 0) {
      if (clipOps.length < ops.length) throw new Error("mixed: shot ops edit a narrated film, clip ops a footage film; not both at once");
      const parsed = TimelineV2.safeParse(film);
      if (!parsed.success) throw new Error("not-footage: clip ops need a footage film (read_timeline it first)");
      // The whole batch, applied together, then the preserve-set gate (S7).
      const checked = checkClipOps(parsed.data, clipOps, instruction);
      if (!checked.ok) throw new Error(`${checked.refusal.code}: ${checked.refusal.message}`);
      // An effect is also checked against the tracks the run measured (ADR 0025).
      const effects = clipOps.flatMap((o) => (o.op === "effect" ? [o] : []));
      if (effects.length > 0) {
        const tracks = resolvedTracks(artifactsUsedBy(createDb(ctx.dbPath ?? MANIFEST), run));
        for (const e of effects) {
          const refused = checkEffect(e, parsed.data, { tracks });
          if (refused !== undefined) throw new Error(`${refused.code}: ${refused.message}`);
        }
      }
    }
    if (ops.some((o) => o.op === "captions") && !/caption|subtitle|\bsubs\b|text/iu.test(instruction)) {
      throw new Error("captions-unasked: captions are drawn only when the person asks for them");
    }
    const refusals = ops.filter((op): op is NarratedOp => !isClipOp(op))
      .map((op) => ({ op, refusal: checkOp(op, facts) }))
      .filter((r) => r.refusal !== undefined);
    if (refusals.length > 0) {
      throw new Error(
        refusals.map((r) => `${"shot" in r.op ? r.op.shot : r.op.op}: ${r.refusal?.message ?? "refused"}`).join(" "),
      );
    }

    const db = createDb(ctx.dbPath ?? MANIFEST);
    let parent = head;
    const nodes: Array<{ id: string; op: unknown }> = [];
    for (const op of ops) {
      const id = editId(run, parent, op);
      putEditNode(db, {
        id, rootRunId: run, ...(parent === undefined ? {} : { parentId: parent }),
        op: JSON.stringify(op), instruction, evidence: ctx.caller, turnId: ctx.turnId ?? null, createdAt: new Date(),
      });
      nodes.push({ id, op });
      parent = id;
    }
    return {
      nodes,
      head: parent ?? "",
      described: ops.map((op) => inNames(describeOp(op), (id) => (film as TimelineV2 | undefined)?.sources?.[id]?.name)),
      evidence: ctx.caller,
    };
  },
});
