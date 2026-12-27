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
