import type { ClipOpInput } from "@core/clip-ops.ts";
import { Edits } from "@core/edits.ts";
import type { runById } from "@core/manifest.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import { clipWords } from "@shared/clip-intent.ts";
import { describeOp, inNames } from "@shared/describe-op.ts";
import { formatForClip } from "@shared/footage-format.ts";
import { shapeLabel } from "@shared/shape-intent.ts";
import { probeFile } from "@shared/video-probe.ts";
import type { Answered } from "@api/answered.ts";
import type { FootageAsk } from "@api/footage-ask.ts";
import { spawnRun, type SpawnOptions } from "@api/spawn-run.ts";
import { pathOf } from "@api/upload-store.ts";

/**
 * Films made of clips a person sent (ADR 0023), started from the chat: a new one, and the
 * same one in another shape. Not the `generate` tool: there is no topic, and nothing here
 * for a director to start on its own.
 */
type Spawn = (o: SpawnOptions) => void;
const stages = (): string[] => topoSort(allStages()).map((s) => s.kind);
const newId = (): string => `run_${Date.now().toString(36)}`;

/** Compose refuses a transition over half of the clip before it, and that would end the run. */
const fitted = (ops: ReadonlyArray<ClipOpInput>, lengths: ReadonlyArray<number>): ClipOpInput[] => ops.flatMap((op): ClipOpInput[] => {
  if (op.op !== "transition") return [op];
  const half = Math.floor((lengths[Number(op.into.slice(-4)) - 1] ?? 0) / 2);
  return half < 80 ? [] : [{ ...op, ms: Math.min(op.ms ?? 500, half) }];
});

const withEdits = (edits: Edits) => (edits.clips?.length || edits.showCaptions !== undefined ? { edits } : {});

/** How long the clip at `i` plays over the one before it. */
const over = (ops: ReadonlyArray<ClipOpInput>, i: number): number => {
  const op = ops.find((o) => o.op === "transition" && o.kind !== "cut" && Number(o.into.slice(-4)) === i);
  return op?.op === "transition" ? op.ms ?? 500 : 0;
};

export async function doFootage(
  ask: Extract<FootageAsk, { kind: "film" }>, o: { threadId: string; spawnWith?: Spawn; root?: string },
): Promise<Answered> {
  let probed;
  try {
    probed = await Promise.all(ask.clips.map((n) => probeFile(pathOf(o.root ?? "uploads", o.threadId, n) ?? n)));
  } catch (err) {
    return { status: 400, body: { kind: "refused", reason: `One of those clips cannot be read: ${err instanceof Error ? err.message : String(err)}` } };
  }
  const formatId = ask.format === "auto" ? formatForClip(probed[0]!) : ask.format;
  const joins = fitted(ask.ops, probed.map((p) => p.durationMs));
  // Read again now the lengths are known: "trim to 20 seconds" needs them.
  const more = clipWords(ask.rest, ask.clips.map((_, i) => `clip-${String(i).padStart(4, "0")}`), ask.clips, probed.map((p, i) => ({ inMs: 0, durationMs: p.durationMs, rate: 1, overMs: over(joins, i) })));
  const edits = Edits.parse({ clips: [...joins, ...more.ops], ...(ask.captions === undefined ? {} : { showCaptions: ask.captions }) });
  const topic = ask.clips.map((n) => n.replace(/\.[^.]+$/u, "")).join(" + ");
  const runId = newId();
  (o.spawnWith ?? spawnRun)({
    runId, projectId: runId, profileId: "footage", formatId, fixtureDir: "", minutes: 1, stages: stages(),
    topic, threadId: o.threadId, attachments: ask.clips, clipOrder: ask.clips,
    ...withEdits(edits),
  });
  const said = [
    ask.clips.length === 1 ? `your clip ${ask.clips[0]}` : `your ${ask.clips.length} clips: ${ask.clips.join(", then ")}`,
    ...(edits.clips ?? []).map((op) => inNames(describeOp(op), (id) => ask.clips[Number(id.slice(-4))])),
    ...(ask.captions === undefined ? [] : [`captions ${ask.captions}`]),
    ...ask.unused.map((n) => `${n} is not used: a sound of your own cannot go under clips yet`),
  ].join(" · ");
  return { status: 202, body: { kind: "run", runId, topic, shape: shapeLabel(formatId), pictures: said, ...(more.rest === "" ? {} : { then: more.rest }) } };
}

/** The same clips with the same edits, on the other canvas. Its project is the same, so nothing is transcribed for a new canvas's sake alone. */
export function reshapeFootage(run: NonNullable<ReturnType<typeof runById>>, formatId: string, spawnWith: Spawn = spawnRun): Answered {
  const runId = newId();
  const edits = Edits.parse(JSON.parse(run.edits));
  spawnWith({
    runId, projectId: run.projectId, profileId: run.profileId, formatId, fixtureDir: run.fixtureDir, minutes: run.targetMinutes,
    stages: stages(), ...withEdits(edits),
  });
  return { status: 202, body: { kind: "run", runId, topic: run.topic, shape: shapeLabel(formatId) } };
}
