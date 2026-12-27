import { expect, test } from "bun:test";
import type { ClipOpInput } from "@core/clip-ops.ts";
import { applyClipOps } from "@shared/clip-apply.ts";
import { checkClipOps } from "@shared/edit-check.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/** "Join with a crossfade", then "put the second clip first": the fade was the second clip's, and went with it to where there is nothing to fade from. */
const ids = ["clip-0000", "clip-0001", "clip-0002"];
const film = buildFootage({ canvas: { width: 1080, height: 1920, fps: 24 }, assets: Object.fromEntries(ids.map((i) => [i, i])),
  clips: ids.map((assetId) => ({ assetId, durationMs: 4000, hasAudio: true })) });
const joins = (...ops: ClipOpInput[]) => applyClipOps(film, ops).segments[0]!.shots.slice(1).map((s) => s.transitionIn.kind);
const fade = (into: string): ClipOpInput => ({ op: "transition", into, kind: "crossfade", ms: 500 });

test("a transition belongs to the join: it stays there when clips change places", () => {
  expect(joins(fade(ids[1]!), fade(ids[2]!), { op: "move", clip: ids[1]!, after: "start" })).toEqual(["crossfade", "crossfade"]);
  expect(joins(fade(ids[2]!), { op: "move", clip: ids[2]!, after: "start" })).toEqual(["cut", "crossfade"]);
});

test("and that is not a change to a clip nobody named", () => {
  const faded = checkClipOps(film, [fade(ids[1]!)]);
  if (!faded.ok) throw new Error("no");
  const moved = checkClipOps(faded.timeline, [{ op: "move", clip: ids[1]!, after: "start" }], "put clip 2 first");
  expect(moved.ok).toBe(true);
  // A transition nobody asked for still is one.
  expect(checkClipOps(film, [fade(ids[2]!)], "shorten clip 1").ok).toBe(false);
});

test("a clip heard before its picture, put first: its picture starts with its voice, and no word is cut into", () => {
  const led = checkClipOps(film, [{ op: "trim", clip: ids[1]!, edge: "start", toMs: 1000 }, { op: "lead", clip: ids[1]!, ms: 250 }]);
  if (!led.ok) throw new Error("no");
  const heardFrom = led.timeline.audio.find((a) => a.linkId === `${ids[1]}-v`)!.inMs;
  // Moved itself, or left first by moving or deleting the one before it.
  for (const [op, said] of [
    [{ op: "move", clip: ids[1]!, after: "start" }, "put clip 2 first"],
    [{ op: "move", clip: ids[0]!, after: ids[2]! }, "put clip 1 last"],
    [{ op: "delete", clip: ids[0]! }, "delete clip 1"],
  ] as const) {
    const out = checkClipOps(led.timeline, [op], said);
    if (!out.ok) throw new Error(`${said}: ${out.refusal.message}`);
    const shot = out.timeline.segments[0]!.shots[0]!, sound = out.timeline.audio.find((a) => a.linkId === `${ids[1]}-v`)!;
    expect(shot.id).toBe(ids[1]!);
    expect(shot.elements[0]).toMatchObject({ inMs: heardFrom });
    expect(sound).toMatchObject({ startMs: 0, inMs: heardFrom });
  }
});
