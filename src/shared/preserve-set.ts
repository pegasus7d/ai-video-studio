import type { ClipOpInput as ClipOp } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { hashJson } from "@core/hash.ts";

/**
 * The preserve-set gate (plan 07 §4.4, [OM §E.3]): diff the film before and after an
 * edit; anything that changed outside the clips in scope is collateral, and refused.
 *
 * The scope is the clips the person's instruction NAMES when it names any — "clip 2",
 * "the last clip", `clip-0001` — and otherwise the clips the ops target. A 7B asked to
 * "speed up clip 2" that also speeds up clip 1 has made the mistake this repo's evals
 * call shotgun; here it is arithmetic to catch. Moving a clip ripples every later
 * clip's start, so starts are not compared — what a clip IS, and the order of the
 * clips nobody named, are.
 */
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];
const pad = (n: number): string => String(n).padStart(4, "0");

/** The clip ids an instruction names. "clip 2" is the second clip supplied: ids are stable across reorders. */
export const mentionedClips = (instruction: string, film: TimelineV2): Set<string> =>
  clipsNamed(instruction, film.segments[0]?.shots.map((s) => s.id) ?? []);

/** The same, of the clips in film order. */
export function clipsNamed(instruction: string, base: ReadonlyArray<string>): Set<string> {
  const out = new Set<string>(instruction.match(/\b(?:clip-\d{4}(?:\.\d+)?|pip-\d+)\b/gu) ?? []);
  for (const m of instruction.matchAll(/\b(?:clip|video)\s+(\d{1,2})\b/giu)) out.add(`clip-${pad(Number(m[1]) - 1)}`);
  for (const m of instruction.matchAll(/\b(first|second|third|fourth|fifth|sixth|last)\s+(?:clip|video)\b/giu)) {
    const word = m[1]!.toLowerCase();
    const id = word === "last" ? base.at(-1) : base[ORDINALS.indexOf(word)];
    if (id !== undefined) out.add(id);
  }
  return out;
}

export function targetsOf(ops: ReadonlyArray<ClipOp>): Set<string> {
  return new Set(ops.flatMap((o) => o.op === "place" || o.op === "music" ? [] : o.op === "transition" ? [o.into] : [o.clip]));
}

const inScope = (id: string, scope: ReadonlySet<string>): boolean =>
  scope.has(id) || [...scope].some((s) => id.startsWith(`${s}.`));

/** What a clip or overlay IS (a fade made shorter to fit a trimmed clip is still that fade), apart from where it happens to start. */
function identities(t: TimelineV2, joins: boolean): { order: string[]; what: Map<string, string>; host: Map<string, string> } {
  const seg = t.segments[0];
  const what = new Map<string, string>();
  const host = new Map<string, string>();
  for (const s of seg?.shots ?? []) {
    const gain = t.audio.filter((a) => s.elements.some((e) => e.id === a.linkId)).map((a) => a.gainDb);
    what.set(s.id, hashJson([s.durationMs, joins ? s.transitionIn.kind : null, s.elements.map(({ startMs: _s, ...e }) => e), gain]));
  }
  for (const { startMs, ...o } of seg?.overlays ?? []) {
    what.set(o.id, hashJson(o));
    const under = seg?.shots.findLast((s) => startMs >= s.startMs && startMs < s.startMs + s.durationMs);
    if (under !== undefined) host.set(o.id, under.id);
  }
  return { order: seg?.shots.map((s) => s.id) ?? [], what, host };
}

/** The ids that changed outside the scope, in film order. Empty means the edit kept to its brief. */
export function collateral(before: TimelineV2, after: TimelineV2, scope: ReadonlySet<string>): string[] {
  // Joins that are all where they were changed no clip, though a move gives them other neighbours.
  const joinsOf = (t: TimelineV2): string => hashJson((t.segments[0]?.shots ?? []).map((s) => s.transitionIn.kind));
  const joins = joinsOf(before) !== joinsOf(after);
  const a = identities(before, joins);
  const b = identities(after, joins);
  const free = (id: string): boolean => !inScope(id, scope) && !inScope(a.host.get(id) ?? "", scope);
  const changed = [...a.what.keys()].filter((id) => free(id) && a.what.get(id) !== b.what.get(id));
  const kept = (order: string[]) => order.filter((id) => free(id) && b.what.has(id));
  const was = kept(a.order);
  const now = kept(b.order);
  const reordered = was.filter((id, i) => now[i] !== id);
  return [...new Set([...changed, ...reordered])];
}
