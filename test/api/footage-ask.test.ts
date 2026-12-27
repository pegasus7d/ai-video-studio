import { describe, expect, test } from "bun:test";
import { footageAsk } from "@api/footage-ask.ts";

/**
 * A message that carries clips is about those clips, whatever its verb (owner, 2026-12-27).
 * "Join these two clips" was refused — no video to edit — and "make a video from these
 * two clips" started a narrated film (thr_my5iw7kx0ys7).
 */
const CLIPS = ["clip1-juno.mp4", "clip2-spiderman.mp4"];
const ask = (text: string, over: Partial<Parameters<typeof footageAsk>[0]> = {}) =>
  footageAsk({ text, attachments: CLIPS, hasRun: false, busy: false, ...over });

describe("footageAsk", () => {
  test.each(["Join these two clips", "combine these", "merge them", "make a vertical video from these two clips", "edit these", "make a video about summer", ""])(
    "%p with clips and no run is a footage film", (text) => {
      expect(ask(text)).toMatchObject({ kind: "film", clips: CLIPS });
    });

  test("the words' order and shape win; no shape said follows the clips", () => {
    expect(ask("the Spider-Man clip, then Juno, in 16:9")).toMatchObject({ clips: [CLIPS[1], CLIPS[0]], format: "long" });
    expect(ask("join these into a vertical video")).toMatchObject({ format: "short" });
    expect(ask("make a reel from these")).toMatchObject({ format: "short" });
    expect(ask("join these with a short crossfade")).toMatchObject({ format: "auto" });
  });

  test("no clips: not its business", () => {
    expect(ask("join these", { attachments: ["a.png"] })).toBeUndefined();
    expect(ask("join these", { attachments: [] })).toBeUndefined();
  });

  test("clips and pictures together: one question, no guess", () => {
    const r = ask("make a video from these", { attachments: [...CLIPS, "face.png"] });
    expect(r?.kind).toBe("ask");
    expect(r?.kind === "ask" ? r.question.match(/\?/gu)?.length : 0).toBe(1);
  });

  test("captions asked for with the join are its captions, not the cutter's work", () => {
    expect(ask("join these with a crossfade and captions")).toMatchObject({ kind: "film", captions: "on", rest: "", ops: [{ op: "transition" }] });
  });

  test("an attached sound is not used, and the film says so", () => {
    expect(ask("join these", { attachments: [...CLIPS, "song.mp3"] })).toMatchObject({ kind: "film", unused: ["song.mp3"] });
  });

  test("a render going refuses, as for any other film", () => {
    expect(ask("join these", { busy: true })?.kind).toBe("refused");
  });

  test("with a film already here: joining clips makes a new one; anything else says it cannot add one", () => {
    expect(ask("join these two", { hasRun: true })?.kind).toBe("film");
    const r = ask("put this at the end", { hasRun: true, attachments: [CLIPS[0]!] });
    expect(r?.kind).toBe("refused");
    expect(r?.kind === "refused" ? r.reason : "").toContain("all its clips");
  });
});
