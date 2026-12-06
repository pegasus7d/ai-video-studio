import { describe, expect, test } from "bun:test";
import { makeContext } from "@pipeline/context.ts";
import { Profile } from "@core/config/profile.schema.ts";
import { Edits, foldLog } from "@core/edits.ts";
import { hashJson } from "@core/hash.ts";
import type { Db } from "@core/db/client.ts";

/**
 * Edits reach a stage the way `sources` and `language` do — through the run, not
 * through params. A pure stage has no params (`pipeline/resolve.ts`), so there is no
 * other channel, and compose must see them BEFORE it hashes its input or an edit
 * would not invalidate the cached Timeline.
 */
const ctx = (edits?: Edits) => makeContext(
  {
    db: {} as Db,
    profile: Profile.parse({ id: "t", route: { compose: ["fixture"] } }),
    runId: "r", projectId: "p",
    format: { id: "f", canvas: { width: 16, height: 16, fps: 1 }, container: "mp4" },
    workDir: "/tmp/x", artifactsDir: "/tmp/x", seed: 0, topic: "t", targetMinutes: 1,
    ...(edits === undefined ? {} : { edits }),
  },
  { stage: () => "compose", provider: () => "p", note: () => {} },
);

describe("ctx.request.edits", () => {
  test("defaults to an empty document, so every existing run is unaffected", () => {
    expect(ctx().request.edits).toEqual(Edits.parse({}));
  });

  test("carries what the run was started with", () => {
    const edits = foldLog([{ op: "retime", shot: "shot-0001", seconds: 5 }]);
    expect(ctx(edits).request.edits.shots["shot-0001"]?.seconds).toBe(5);
  });
});

describe("the hash, which is what makes an edit a cache miss", () => {
  const input = (edits: Edits) => ({ canvas: { width: 16, height: 16, fps: 1 }, beats: [], edits });

  test("a different edit changes compose's input hash", () => {
    const a = hashJson(input(foldLog([])));
    const b = hashJson(input(foldLog([{ op: "retime", shot: "shot-0001", seconds: 5 }])));
    expect(a).not.toBe(b);
  });

  test("the same edit hashes the same, so re-rendering it is a cache HIT", () => {
    const once = foldLog([{ op: "retime", shot: "shot-0001", seconds: 5 }]);
    const twice = foldLog([{ op: "retime", shot: "shot-0001", seconds: 5 }]);
    expect(hashJson(input(once))).toBe(hashJson(input(twice)));
  });

  test("undoing back to a rendered state restores that state's hash", () => {
    // The whole economics of the editor: stepping back is reuse, not a re-render.
    const start = foldLog([]);
    const edited = foldLog([{ op: "retime", shot: "shot-0001", seconds: 5 }]);
    const undone = foldLog([]);
    expect(hashJson(input(undone))).toBe(hashJson(input(start)));
    expect(hashJson(input(undone))).not.toBe(hashJson(input(edited)));
  });
});
