import { loadPack } from "@core/agent-pack.ts";
import { loadProfile } from "@core/config/load.ts";
import { direct } from "@core/agent-run.ts";
import { decisionSchema } from "@core/decision.ts";
import { createDb } from "@core/db/client.ts";
import { budgetOf, erase, MANIFEST } from "@core/tool.ts";
import { nextSeq, putToolCall } from "@core/tool-log.ts";
import { localModel } from "@shared/local-director.ts";
import { begin, describeCall, finish, step } from "@api/director-turns.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { Timeline } from "@core/timeline.ts";
import { isFootage } from "@core/timeline-read.ts";
import { clipCatalogue } from "@shared/clip-catalogue.ts";
import proposeEdit from "@tools/propose_edit.ts";
import checkFilm from "@tools/check_film.ts";

/**
 * One turn of the editor agent, from the chat.
 *
 * It is given `propose_edit` and `check_film` and nothing else: staging costs
 * nothing and is undoable, and reading the check is how a vague instruction becomes
 * a specific one. Rendering is deliberately absent — a person says "render it", and
 * that is a different intent the router already understands.
 */
export interface DirectorRequest {
  readonly director: string;
  /** The profile's `director.model`; absent means the pack's own (plan 07 §4.5). */
  readonly model?: string;
  readonly request: string;
  readonly runId: string;
  readonly shots: ReadonlyArray<ShotFacts>;
  /** The film itself: a footage film is edited by clip ops, checked against it. */
  readonly film?: Timeline;
  readonly head?: string;
}

/**
 * Code picks the pack (plan 07 §4.4): `cutter` for a film whose base track is video,
 * the profile's director otherwise. Two closed vocabularies, never one open one, and
 * the model never chooses between them.
 */
export function packFor(film: Timeline | undefined, configured: string): string {
  return film !== undefined && isFootage(film) ? "cutter" : configured;
}

/** Which agent (and model) a profile names, or none. Absent means the feature is off. */
export async function directorOf(
  profileId: string,
): Promise<{ readonly pack: string; readonly model?: string | undefined } | undefined> {
  try {
    return (await loadProfile(`profiles/${profileId}.yaml`)).director;
  } catch {
    return undefined;
  }
}

/**
 * Start a turn and answer at once with its id.
 *
 * The work keeps going behind the response, and the browser watches it. Blocking
 * for eight seconds and then producing a finished card hides the only part of this
 * that is reassuring: that it is reading the film before it changes it.
 */
export function startDirector(req: DirectorRequest): string {
  const turnId = `turn_${Date.now().toString(36)}`;
  begin(turnId, req.director);
  void runDirector(req, turnId)
    .then((reply) => finish(turnId, reply))
    .catch((err: unknown) => finish(turnId, {
      kind: "refused",
      reason: err instanceof Error ? err.message : String(err),
      turnId,
    }));
  return turnId;
}

export async function runDirector(
  req: DirectorRequest, existingTurn?: string,
): Promise<Record<string, unknown>> {
  const footage = req.film !== undefined && isFootage(req.film) ? req.film : undefined;
  const pack = loadPack("agents", packFor(req.film, req.director));
  const kit = [erase(proposeEdit), erase(checkFilm)];
  const turnId = existingTurn ?? `turn_${Date.now().toString(36)}`;
  const db = createDb(MANIFEST);
  let seq = nextSeq(db, turnId);

  const catalogue = footage !== undefined ? clipCatalogue(footage) : req.shots.map((s) =>
    `${s.id}  ${(s.durationMs / 1000).toFixed(1)}s (min ${(s.durationMs / 1000).toFixed(1)}s) — ` +
    `"${s.cues.slice(0, 9).join(" ")}"`).join("\n");

  const out = await direct({
    request: `${req.request}\n\nThe film:\n${catalogue}`,
    system: pack.template.system,
    tools: kit,
    model: localModel({ system: pack.template.system, tools: kit, model: req.model ?? pack.model.id,
      schema: decisionSchema(kit, { vocabulary: footage === undefined ? "shots" : "clips" }) }),
    ctx: {
      caller: req.director,
      busy: () => false,
      // Staging only, and staging costs no minutes — but the budget is set anyway,
      // because a tool that becomes costly later must not silently become unbounded.
      budget: budgetOf(1),
      turnId,
      onCall: (c) => {
        putToolCall(db, { ...c, turnId, seq });
        seq += 1;
        // Said in the person's terms, not the log's: "reading the film", not
        // "read_timeline ok". The log is for debugging; this is for waiting.
        step(turnId, describeCall(c.tool, c.ok));
      },
    },
    turnId,
    maxCalls: 4,
    inject: { run: req.runId, facts: req.shots, instruction: req.request, ...(footage === undefined ? {} : { film: footage }),
      ...(req.head === undefined ? {} : { head: req.head }) },
  });

  const staged = out.calls.find((c) => c.tool === "propose_edit" && c.ok);
  if (out.kind === "ask") {
    return { kind: "ask", question: out.question, turnId };
  }
  if (staged !== undefined) {
    const v = staged.result as { nodes: unknown[]; head: string; described: string[] };
    return { kind: "staged", nodes: v.nodes, head: v.head, described: v.described, turnId };
  }
  return {
    kind: "refused",
    reason: out.reason ?? "I could not turn that into a change I am allowed to make.",
    turnId,
  };
}
