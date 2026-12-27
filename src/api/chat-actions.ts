import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runTool } from "@core/tool-run.ts";
import { contextFor as toolContext } from "@api/tool-context.ts";
import renderTool from "@tools/render.ts";
import generateTool from "@tools/generate.ts";
import proposeEditTool from "@tools/propose_edit.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";
import type { Db } from "@core/db/client.ts";
import type { Timeline } from "@core/timeline.ts";
import type { Edits } from "@core/edits.ts";
import { runById } from "@core/manifest.ts";
import { formatFor, shapeByModel, shapeLabel, type Shape } from "@shared/shape-intent.ts";
import { kindOf } from "@api/upload-kinds.ts";
import { reshapeFootage } from "@api/footage-run.ts";
import type { Answered } from "@api/answered.ts";
import type { SpawnOptions } from "@api/spawn-run.ts";
import { PAINTED, paintedRun } from "@api/painted-run.ts";
import { animateSaid } from "@shared/animate.ts";
import type { AnimateLevel, Captions } from "@core/config/profile.schema.ts";
import { loadRecipe, routeFor } from "@core/config/load.ts";
import { createDb } from "@core/db/client.ts";
import { MANIFEST } from "@core/tool.ts";
import { recipeForRun } from "@api/chat-recipe.ts";
import { providersFor } from "@core/registry.ts";

/**
 * What the two staging intents DO, as distinct from how the route answers.
 *
 * Split from `chat.ts` at the 200-line budget on a seam worth having: that file
 * parses a request, keeps the thread's messages and answers over HTTP. This decides
 * what an intent means, which is the part a CLI or a director would want too.
 */
/** A throw, as an answer: a bare 500 leaves the message in the chat with nothing under it. */
export const threw = (err: unknown): Answered =>
  ({ status: 400, body: { kind: "refused", reason: `That did not start: ${err instanceof Error ? err.message : String(err)}` } });

export async function doGenerate(opts: {
  topic: string; animated: boolean; images?: number | undefined;
  animate?: AnimateLevel | undefined; captions?: Captions | undefined;
  language?: string | undefined; narration?: string | undefined;
  minutes: number; formatId: string; profileId?: string | undefined;
  sources?: string | undefined; threadId?: string | undefined;
  attachments: ReadonlyArray<string>;
  /** The whole sentence: "3D", "cartoon" or "full quality" in it makes a painted film (ADR 0043), unless a profile is named. */
  said?: string | undefined;
  /** The person said yes to an estimate above three Colab units (ADR 0045). */
  confirmed?: boolean | undefined;
}): Promise<Answered> {
  const painted = opts.said === undefined || opts.profileId !== undefined ? undefined : await paintedRun({ ...opts, said: opts.said });
  if (painted?.ok === false) return { status: 400, body: { kind: "refused", reason: painted.reason } };
  const topic = painted?.topic ?? opts.topic;
  // The thread's own recipe, if somebody changed it, and the Colab units it would spend.
  const recipe = await recipeForRun(createDb(MANIFEST), opts.threadId, { minutes: opts.minutes, confirmed: opts.confirmed, painted: painted === undefined ? undefined : { quality: painted.quality, profileId: painted.profileId } });
  if ("ask" in recipe) return { status: 200, body: { kind: "estimate", says: recipe.ask.says, units: recipe.ask.units, minutes: recipe.ask.minutes, text: opts.said ?? "" } };
  const ctx = toolContext({
    caller: "chat",
    ...(opts.threadId === undefined
      ? {} : { threadId: opts.threadId, attachments: opts.attachments }),
    ...(opts.profileId === undefined ? {} : { profileId: opts.profileId }),
    formatId: opts.formatId,
    // A changed recipe is what runs, and its own quality setting wins over the words'.
    ...(painted === undefined ? {} : { ...PAINTED, profileId: painted.profileId, ...(recipe.recipeRules === true ? {} : { quality: painted.quality }), ...(painted.series === undefined ? {} : { series: painted.series }) }),
    ...(recipe.profileId === undefined ? {} : { profileId: recipe.profileId }),
    minutes: opts.minutes,
    ...(opts.sources === undefined ? {} : { sources: opts.sources }),
  });
  const res = await runTool(generateTool as never, {
    topic, animated: opts.animated,
    ...(opts.images === undefined ? {} : { images: opts.images }),
    ...(opts.animate === undefined ? {} : { animate: opts.animate }),
    ...(opts.captions === undefined ? {} : { captions: opts.captions }),
    ...(opts.language === undefined ? {} : { language: opts.language }),
    ...(opts.narration === undefined ? {} : { narration: opts.narration }),
  } as never, ctx);
  if (!res.ok) {
    return {
      status: res.code === "busy" ? 409 : 400,
      body: { kind: "refused", error: res.detail, code: res.code },
    };
  }
  const runId = (res.value as { runId: string }).runId;
  if (painted !== undefined) return { status: 202, body: { kind: "run", runId, topic, ...pictures(painted.says) } };
  return {
    status: 202,
    body: {
      kind: "run", runId, topic,
      // Said back, so a wrong reading costs one word to correct ("make it landscape").
      shape: shapeLabel(opts.formatId),
      animate: await saysAnimate(opts.profileId ?? (opts.animated ? "fast-animated" : "hybrid-fast"), opts),
      ...pictures(picturesSaid(opts.attachments, opts.images)),
    },
  };
}

const saysAnimate = async (id: string, o: { animate?: AnimateLevel | undefined; images?: number | undefined }): Promise<string> =>
  animateSaid(o.animate ?? await loadRecipe(id).then((r) => r.animate, () => "off" as const), o.images, await videoMissing(id).catch(() => undefined));

/** Why a shot cannot be marked to move: staged, the mark would change nothing (ADR 0050). */
export async function cannotAnimate(profileId: string | undefined, ops: ReadonlyArray<unknown>): Promise<string | undefined> {
  if (profileId === undefined || !(ops as ReadonlyArray<{ op?: unknown; on?: unknown }>).some((o) => o.op === "animate" && o.on !== false)) return undefined;
  return (await videoMissing(profileId).catch(() => undefined)) === undefined ? undefined : "The pictures of this film stay still: nothing here animates one any more. Ask for a 3D animated film to see things move.";
}

/** Why the profile's image-to-video cannot run (none routed, or its tool is not there), or undefined
 *  when it can: the chat must not promise animation the machine cannot make (i2v #8). */
export async function videoMissing(profileId: string): Promise<string | undefined> {
  const id = routeFor(await loadRecipe(profileId), "video");
  if (id === undefined || id === "none") return `no image-to-video model in the ${profileId} profile`;
  const a = await providersFor("video").find((p) => p.meta.id === id)?.isAvailable();
  return a === undefined ? `${id} is not registered` : a.ok ? undefined : a.reason;
}

/**
 * What the run will do with the pictures the message carried, said plainly: the
 * router uses every attached image and generates only the count asked for beyond
 * them (`apply-brief.ts`). run_mxkcsqwb said nothing and generated ten beside five.
 */
export function picturesSaid(attachments: ReadonlyArray<string>, asked?: number): string | undefined {
  const n = attachments.filter((a) => kindOf(a) === "image").length;
  if (n === 0) return undefined;
  return `using your ${n} image${n === 1 ? "" : "s"}, generating ${Math.max(0, (asked ?? 0) - n)}`;
}
const pictures = (said: string | undefined) => (said === undefined ? {} : { pictures: said });

/** The request's own format wins; then the words; the model only when they contradict. */
// ponytail: the model's one-word call is not in `llm_calls`; record it if it is ever wrong.
export async function decideFormat(
  explicit: unknown, words: Shape | "ask", said: string, sent: ReadonlyArray<string> = [],
): Promise<string> {
  if (typeof explicit === "string") return explicit;
  // No shape in the words and a clip attached: `auto`, the clip's own shape (footage-format.ts).
  if (words === "ask" && sent.some((n) => /\.(mp4|mov|m4v|webm|mkv)$/i.test(n))) return "auto";
  return formatFor(undefined, words === "ask" ? await shapeByModel(said) : words);
}

/**
 * "make it vertical": the same topic, length, profile and notes, in the other shape.
 * A new run, not an edit — the canvas is a run input, and every picture is redrawn for it.
 * ponytail: staged edits and an asked image count do not carry over; a run stores neither.
 */
export async function doReshape(db: Db, opts: { runId: string; format: Shape; threadId?: string | undefined }, spawnWith?: (o: SpawnOptions) => void): Promise<Answered> {
  const run = runById(db, opts.runId);
  if (run === undefined) return { status: 400, body: { kind: "refused", error: `no run ${opts.runId}` } };
  if (run.formatId === PAINTED.formatId) return { status: 200, body: { kind: "refused", reason: "A painted 3D film is only made in 9:16 for now." } };
  if (run.formatId === opts.format) {
    return { status: 200, body: { kind: "refused", error: `It is already ${shapeLabel(opts.format)}.` } };
  }
  if (run.profileId === "footage") return reshapeFootage(run, opts.format, spawnWith);
  return doGenerate({
    topic: run.topic, animated: run.profileId === "fast-animated", minutes: run.targetMinutes,
    formatId: opts.format, profileId: run.profileId,
    ...(run.sources === "" ? {} : { sources: run.sources }),
    captions: (JSON.parse(run.edits) as Edits).showCaptions,
    // The owner's narration travels with the film (ADR 0032); its language is read off it again.
    narration: existsSync(join(run.fixtureDir, "narration.txt")) ? readFileSync(join(run.fixtureDir, "narration.txt"), "utf8") : undefined,
    threadId: opts.threadId, attachments: [],
  });
}

/** Render `runId` as it stands at `atNode`. */
export async function doRender(runId: string, atNode: string, ctx = toolContext({ caller: "chat" })): Promise<Answered> {
  const res = await runTool(renderTool as never, { run: runId, head: atNode } as never, ctx);
  return res.ok ? { status: 202, body: { kind: "run", ...(res.value as Record<string, unknown>) } }
    : { status: res.code === "busy" ? 409 : 400, body: { kind: "refused", error: res.detail, code: res.code } };
}

/**
 * "add captions": the switch, rendered at once, because a card that says "captions on" is
 * nothing to look at. Whatever is staged under it renders with it.
 */
export async function doCaptions(o: { runId: string; show: Captions; said: string; head?: string | undefined }, ctx = toolContext({ caller: "chat" })): Promise<Answered> {
  const staged = await doStage({ runId: o.runId, shots: [], ops: [{ op: "captions", show: o.show }], instruction: o.said, head: o.head }, ctx);
  return staged.status === 201 ? doRender(o.runId, String(staged.body["head"]), ctx) : staged;
}

export async function doStage(opts: {
  runId: string | undefined; shots: ReadonlyArray<ShotFacts>;
  ops: unknown[]; instruction: string; head?: string | undefined;
  /** A footage film: what clip ops are checked against. */
  film?: Timeline | undefined;
}, ctx = toolContext({ caller: "chat" })): Promise<Answered> {
  const still = await cannotAnimate(runById(createDb(MANIFEST), opts.runId ?? "")?.profileId, opts.ops);
  if (still !== undefined) return { status: 200, body: { kind: "refused", reason: still } };
  const res = await runTool(proposeEditTool as never, {
    run: opts.runId ?? "", facts: opts.shots, ops: opts.ops,
    instruction: opts.instruction,
    ...(opts.head === undefined ? {} : { head: opts.head }),
    ...(opts.film === undefined ? {} : { film: opts.film }),
  } as never, ctx);
  if (!res.ok) {
    return { status: 400, body: { kind: "refused", error: res.detail, code: res.code } };
  }
  const v = res.value as { nodes: unknown[]; head: string; described: string[] };
  return {
    status: 201,
    body: { kind: "staged", nodes: v.nodes, head: v.head, described: v.described },
  };
}
