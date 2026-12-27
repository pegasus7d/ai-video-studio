import { describe, expect, test } from "bun:test";
import type { ClipOpInput } from "@core/clip-ops.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { clipWords } from "@shared/clip-intent.ts";
import { checkClipOps } from "@shared/edit-check.ts";
import { placements, sourceFrameAt } from "@shared/footage.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/**
 * How two clips meet (ADR 0046). A crossfade held the outgoing clip's last frame still and
 * cut its sound dead: both clips now play through it, so the film is that much shorter.
 */
const word = (w: string, startMs: number, endMs: number) => ({ word: w, startMs, endMs });
const film = buildFootage({ canvas: { width: 320, height: 180, fps: 24 }, assets: { "clip-0000": "a", "clip-0001": "b", "clip-0002": "c" }, clips: [
  { assetId: "clip-0000", durationMs: 5000, hasAudio: true, words: [word("Jump?", 1000, 2000)], measured: { speech: { startMs: 1000, endMs: 2000 } } },
  { assetId: "clip-0001", durationMs: 5000, hasAudio: true, words: [word("Wait!", 3000, 4000)], measured: { speech: { startMs: 3000, endMs: 4000 } } },
  { assetId: "clip-0002", durationMs: 4000, hasAudio: true },
] });
const fade = (ms = 500): ClipOpInput => ({ op: "transition", into: "clip-0001", kind: "crossfade", ms });
const after = (...ops: ClipOpInput[]): TimelineV2 => {
  const r = checkClipOps(film, ops);
  if (!r.ok) throw new Error(`${r.refusal.code}: ${r.refusal.message}`);
  return TimelineV2.parse(r.timeline);
};
const starts = (t: TimelineV2) => t.segments[0]!.shots.map((s) => s.startMs);
const sound = (t: TimelineV2, i: number) => t.audio.find((a) => a.linkId === `clip-000${i}-v`)!;
const picture = (t: TimelineV2, i: number) => {
  const e = t.segments[0]!.shots.find((s) => s.id === `clip-000${i}`)!.elements[0]!;
  if (e.kind !== "video") throw new Error("no video");
  return e;
};

describe("a crossfade", () => {
  test("overlaps the clips: the film is shorter by it, and nothing of either is lost", () => {
    const t = after(fade());
    expect(starts(t)).toEqual([0, 4500, 9500]);
    expect(t.segments[0]!.durationMs).toBe(13_500);
    expect([0, 1].map((i) => picture(t, i).durationMs)).toEqual([5000, 5000]);
  });

  test("the outgoing clip shows a new frame at every frame of it", () => {
    const [a] = placements(after(fade()));
    const shown = Array.from({ length: 12 }, (_, k) => sourceFrameAt(a!, 4.5 + k / 24, 24));
    expect(shown).toEqual(Array.from({ length: 12 }, (_, k) => 108 + k));
  });

  test("the sound fades with the picture; a plain cut only takes the click off", () => {
    const t = after(fade());
    expect([0, 1, 2].map((i) => [sound(t, i).fadeInMs, sound(t, i).fadeOutMs])).toEqual([[0, 500], [500, 10], [10, 0]]);
    expect(sound(t, 1).startMs).toBe(4500);
  });

  test("two pieces of one clip still play as one: no fade where nothing was cut", () => {
    const t = after({ op: "split", clip: "clip-0002", atMs: 2000 });
    expect(t.audio.slice(-2).map((a) => [a.fadeInMs, a.fadeOutMs])).toEqual([[10, 0], [0, 0]]);
  });

  test("a clip trimmed short after it keeps a fade that fits, and is not refused for it", () => {
    const faded = checkClipOps(film, [fade()]);
    if (!faded.ok) throw new Error("no");
    const r = checkClipOps(faded.timeline, [{ op: "trim", clip: "clip-0000", edge: "end", toMs: 600 }], "trim the first clip");
    expect(r.ok && r.timeline.segments[0]!.shots[1]!.transitionIn).toEqual({ kind: "crossfade", durationMs: 300 });
  });

  test("read back and written again it is the same film", () => {
    const t = after(fade(), { op: "lead", clip: "clip-0001", ms: 250 });
    const again = checkClipOps(t, []);
    expect(again.ok && again.timeline).toEqual(t);
  });

  test("“trim to 9 seconds” counts the overlap", () => {
    const spans = film.segments[0]!.shots.map((s, i) => ({ inMs: 0, durationMs: s.durationMs, rate: 1, ...(i === 1 ? { overMs: 500 } : {}) }));
    const { ops } = clipWords("trim to 9 seconds", ["clip-0000", "clip-0001", "clip-0002"], ["a", "b", "c"], spans);
    expect(after(fade(), ...ops).segments[0]!.durationMs).toBe(9000);
  });
});

/** Where a source moment of a clip is in the film: by its picture, and by its sound. */
const pictureAt = (t: TimelineV2, i: number, ms: number) => t.segments[0]!.shots.find((s) => s.id === `clip-000${i}`)!.startMs + ms - picture(t, i).inMs;
const soundAt = (t: TimelineV2, i: number, ms: number) => sound(t, i).startMs + ms - sound(t, i).inMs;
const soundEnd = (t: TimelineV2, i: number) => sound(t, i).startMs + sound(t, i).outMs! - sound(t, i).inMs;

describe("sound that leads or trails its picture", () => {
  test("hear Pim before we see him: the line starts that long before the cut, and the lips still match", () => {
    const t = after({ op: "lead", clip: "clip-0001", ms: 250 });
    expect(starts(t)[1]).toBe(5000);
    expect(sound(t, 1).startMs).toBe(4750);
    expect(soundAt(t, 1, 3000)).toBeLessThan(5000 - 150);
    expect(soundAt(t, 1, 3500)).toBe(pictureAt(t, 1, 3500));
    expect(soundEnd(t, 0)).toBe(4750);
  });

  test("a clip where nobody speaks leads with what was trimmed off its start", () => {
    const t = after({ op: "trim", clip: "clip-0002", edge: "start", toMs: 1000 }, { op: "lead", clip: "clip-0002", ms: 300 });
    expect(picture(t, 2).inMs).toBe(1000);
    expect(sound(t, 2)).toMatchObject({ inMs: 700, startMs: 9700 });
  });

  test("the first clip's words run on over the second's picture", () => {
    const t = after({ op: "lead", clip: "clip-0000", ms: -250 });
    const cut = starts(t)[1]!;
    expect(soundAt(t, 0, 2000)).toBeGreaterThan(cut + 150);
    expect(soundEnd(t, 0)).toBe(cut + 250);
    expect(sound(t, 1).startMs).toBe(cut + 250);
    expect(soundAt(t, 1, 3500)).toBe(pictureAt(t, 1, 3500));
  });

  test("two voices never overlap: refused where the other clip is speaking", () => {
    const talking = checkClipOps(film, [{ op: "trim", clip: "clip-0000", edge: "end", toMs: 2000 }, { op: "lead", clip: "clip-0001", ms: 250 }]);
    expect(!talking.ok && talking.refusal).toMatchObject({ code: "overlap", message: expect.stringContaining("speaking") });
  });

  test("the first clip has nothing to lead into, and a muted one has no sound to lead with", () => {
    const code = (...ops: ClipOpInput[]) => { const r = checkClipOps(film, ops); return r.ok ? "ok" : r.refusal.code; };
    expect(code({ op: "lead", clip: "clip-0000", ms: 250 })).toBe("no-such-clip");
    expect(code({ op: "lead", clip: "clip-0002", ms: -250 })).toBe("no-such-clip");
    expect(code({ op: "audio", clip: "clip-0001", keep: false }, { op: "lead", clip: "clip-0001", ms: 250 })).toBe("no-sound");
  });

  test("the words for it", () => {
    const ids = ["clip-0000", "clip-0001"], names = ["juno.mp4", "pim.mp4"];
    const read = (said: string) => clipWords(said, ids, names, ids.map(() => ({ inMs: 0, durationMs: 5000, rate: 1, live: undefined })));
    expect(read("let me hear Pim's clip before we see it")).toEqual({ ops: [{ op: "lead", clip: "clip-0001", ms: 250 }], rest: "" });
    expect(read("start the sound of the second clip 0.4 s early")).toEqual({ ops: [{ op: "lead", clip: "clip-0001", ms: 400 }], rest: "" });
    for (const said of ["let Pim's voice start just before the cut", "start Pim's voice before the cut", "have Pim's line come in slightly before the picture cuts"]) {
      expect(read(said)).toEqual({ ops: [{ op: "lead", clip: "clip-0001", ms: 250 }], rest: "" });
    }
    // Something else falling before the cut is not a sound leading its picture.
    expect(read("trim Pim's clip just before the cut").ops).toEqual([]);
    expect(read("let the first clip's sound run on into the next")).toEqual({ ops: [{ op: "lead", clip: "clip-0000", ms: -250 }], rest: "" });
  });
});
