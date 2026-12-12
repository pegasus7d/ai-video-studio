import { foldLog, EditOp, type Edits } from "@core/edits.ts";
import type { Goal } from "@core/agent-goal.ts";
import type { TimelineV1 } from "@core/timeline.ts";
import type { ToolCallRecord } from "@core/tool.ts";
import { buildTimeline, type ComposeBeat } from "@stages/compose/build.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";

/**
 * The measure loop v2 holds an editing turn to (plan 07 §4.5): P0 + P1 findings
 * over the film with the turn's staged ops folded in.
 *
 * Folded by compose's own `buildTimeline`, not by arithmetic beside it: a measure
 * that disagreed with the fold would reward an edit the render then undoes (a retime
 * of the last shot does not lengthen the last LINE unless the film has a tail — the
 * fold knows that and a shortcut would not).
 */

/** A finished v1 Timeline back into the fold's input, so edits can be re-applied. */
export function refold(film: TimelineV1, ops: ReadonlyArray<EditOp>): TimelineV1 {
  const seg = film.segments[0];
  if (seg === undefined) return film;
  const narration = film.audio.filter((a) => a.role === "narration");
  const bed = film.audio.find((a) => a.role === "music");
  const first = seg.shots[0];
  const last = seg.shots.at(-1);
  const leadInMs = Math.max(0, (narration[0]?.startMs ?? 0) - (first?.startMs ?? 0));
  // A tail shows as the last line held to the last frame; its length is not recorded,
  // so the product's own 2 s is assumed (compose/stage.ts).
  const end = (last?.startMs ?? 0) + (last?.durationMs ?? 0);
  const tailMs = seg.captions.at(-1)?.endMs === end && (last?.durationMs ?? 0) > 2000 ? 2000 : 0;

  const beats: ComposeBeat[] = seg.shots.map((s, i) => {
    const spoken = s.startMs + (i === 0 ? leadInMs : 0);
    const breath = (i === 0 ? leadInMs : 0) + (i === seg.shots.length - 1 ? tailMs : 0);
    return {
      index: Number(/\d+$/u.exec(s.id)?.[0] ?? i),
      text: "",
      audioAsset: narration[i]?.assetId ?? `nar-${i}`,
      audioDurationMs: s.durationMs - breath,
      imageAsset: s.assetId,
      words: seg.captions
        .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
        .map((c) => ({ word: c.text, startMs: c.startMs - spoken, endMs: c.endMs - spoken })),
    };
  });
  // The film's own moves and gains stand unless an op changes them.
  const edits = foldLog(ops);
  const shots: Edits["shots"] = {};
  seg.shots.forEach((s, i) => {
    const e = edits.shots[s.id];
    shots[s.id] = e?.cut === true ? e : { from: s.from, to: s.to, gainDb: narration[i]?.gainDb ?? 0, ...e };
  });

  return buildTimeline({
    canvas: film.canvas, beats, assets: film.assets, leadInMs, tailMs,
    edits: { shots, captions: edits.captions },
    ...(bed === undefined ? {} : { bed: { assetId: bed.assetId, gainDb: bed.gainDb } }),
  });
}

/** The ops of every staging that succeeded this turn, in order. */
export const stagedOps = (calls: ReadonlyArray<ToolCallRecord>): EditOp[] =>
  calls.filter((c) => c.ok && c.tool === "propose_edit")
    .flatMap((c) => ((c.args as { ops?: unknown[] }).ops ?? []))
    .flatMap((o) => { const p = EditOp.safeParse(o); return p.success ? [p.data] : []; });

/** P0 + P1 over the film as staged (P0 blocks); `seen` is the count and the three worst lines. */
export function filmGoal(film: TimelineV1): Goal {
  return {
    measure: (calls) => {
      const findings = checkTimeline(refold(film, stagedOps(calls)))
        .filter((f) => f.level === "P0" || f.level === "P1");
      const worst = findings.slice(0, 3).map((f) => `  ${f.level} ${f.message}`);
      return Promise.resolve({
        value: findings.length,
        blocking: findings.filter((f) => f.level === "P0").length,
        seen: [`${findings.length} P0/P1 findings`, ...worst].join("\n"),
      });
    },
  };
}
