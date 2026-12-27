import { loadPack } from "@core/agent-pack.ts";
import { loadRecipe } from "@core/config/load.ts";
import { direct } from "@core/agent-run.ts";
import { decisionSchema } from "@core/decision.ts";
import { createDb } from "@core/db/client.ts";
import { budgetOf, erase, MANIFEST } from "@core/tool.ts";
import { localModel } from "@shared/local-director.ts";
import { begin } from "@api/director-turns.ts";
import { recorder } from "@api/turn-events.ts";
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
  /** The longest the model may be silent before the turn ends and says so. */
  readonly quietMs?: number;
  /** Told how the turn ended, once: a refusal gives the message's files back. */
  readonly onReply?: (reply: Record<string, unknown>) => void;
}

/**
 * Code picks the pack (plan 07 §4.4): `cutter` for a film whose base track is video,
 * the profile's director otherwise. Two closed vocabularies, never one open one, and
 * the model never chooses between them.
 */
export function packFor(film: Timeline | undefined, configured: string): string {
  return film !== undefined && isFootage(film) ? "cutter" : configured;
}

/** The first answer loads the model: 78 s was measured on this Mac. */
const QUIET_MS = 180_000;

/** Which agent (and model) a profile names, or none. Absent means the feature is off. */
export async function directorOf(
  profileId: string,
): Promise<{ readonly pack: string; readonly model?: string | undefined } | undefined> {
  try {
    return (await loadRecipe(profileId)).director;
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
  const rec = recorder(createDb(MANIFEST), turnId, req.director);
  // The answer is a row too (`reply`), so a reload shows how the turn ended.
  void runDirector(req, turnId, rec)
    .catch((err: unknown) => ({ kind: "refused", reason: err instanceof Error ? err.message : String(err), turnId }))
    .then((reply) => { req.onReply?.(reply); rec.close(reply); });
  return turnId;
}

export async function runDirector(
  req: DirectorRequest, turnId: string,
  { onStart, onCall }: Pick<ReturnType<typeof recorder>, "onStart" | "onCall">,
): Promise<Record<string, unknown>> {
  const footage = req.film !== undefined && isFootage(req.film) ? req.film : undefined;
  const pack = loadPack("agents", packFor(req.film, req.director));
  const kit = [erase(proposeEdit), erase(checkFilm)];

  const catalogue = footage !== undefined ? clipCatalogue(footage) : req.shots.map((s) =>
    `${s.id}  ${(s.durationMs / 1000).toFixed(1)}s (min ${(s.durationMs / 1000).toFixed(1)}s) — ` +
    `"${s.cues.slice(0, 9).join(" ")}"`).join("\n");

  const quietMs = req.quietMs ?? QUIET_MS;
  let silent: string | undefined;
  const ask = localModel({ system: pack.template.system, tools: kit, model: req.model ?? pack.model.id, maxMs: quietMs,
    schema: decisionSchema(kit, { vocabulary: footage === undefined ? "shots" : "clips" }),
    onError: (err) => {
      const late = err instanceof Error && err.name === "TimeoutError";
      silent = late ? `The editing model did not answer within ${Math.ceil(quietMs / 1000)} s, so nothing was changed. Say it again, or name the clip and the change.`
        : `The editing model could not be used, so nothing was changed: ${err instanceof Error ? err.message : String(err)}`;
    } });

  const out = await direct({
    request: `${req.request}\n\nThe film:\n${catalogue}`,
    system: pack.template.system,
    tools: kit,
    // Silent once is silent: asking again would wait as long again.
    model: (prompt) => (silent === undefined ? ask(prompt) : Promise.resolve({ done: true })),
    ctx: {
      caller: req.director,
      busy: () => false,
      // Staging only, and staging costs no minutes — but the budget is set anyway,
      // because a tool that becomes costly later must not silently become unbounded.
      budget: budgetOf(1),
      turnId,
      onCall,
    },
    onStart,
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
    reason: silent ?? out.reason ?? "I could not turn that into a change I am allowed to make.",
    turnId,
  };
}
