import { describe, expect, test } from "bun:test";
import type { ClipOpInput } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { applyClipOps } from "@shared/clip-apply.ts";
import { quietIn } from "@shared/clip-measure.ts";
import { voicedSpans } from "@shared/clip-words.ts";
import { readClips } from "@api/edit-turn.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/** Long pauses inside a clip, on the film of thr_my5t2ufcob4p: Juno says her line twice, three seconds apart, with a rustle between. */
const w = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });
const JUNO = [w("Pim,", 0, 640), w("watch", 740, 980), w("this.", 980, 1300), w("Pim,", 3980, 4620), w("watch", 4640, 4940), w("this.", 4940, 5260)];
const QUIET = [{ startMs: 0, endMs: 400 }, { startMs: 1420, endMs: 2490 }, { startMs: 2620, endMs: 4380 }, { startMs: 5360, endMs: 5875 }];
const film = buildFootage({ canvas: { width: 1080, height: 1920, fps: 24 }, assets: { "clip-0000": "a", "clip-0001": "b" }, clips: [
  { assetId: "clip-0000", name: "juno-line.mp4", durationMs: 5875, hasAudio: true, words: JUNO, measured: { live: { startMs: 0, endMs: 5875 }, quiet: QUIET } },
  { assetId: "clip-0001", name: "pim-reply.mp4", durationMs: 5875, hasAudio: true, words: [w("Wait,", 3800, 4280), w("enough?", 4440, 5220)], measured: { live: { startMs: 0, endMs: 5875 }, quiet: [{ startMs: 0, endMs: 4000 }, { startMs: 5260, endMs: 5875 }] } },
] });
const after = (t: TimelineV2, said: string) => { const { ops, rest } = readClips(t, said); expect(rest).toBe(""); return applyClipOps(t, ops); };
/** What of each clip's source is played, piece by piece. */
const played = (t: TimelineV2) => t.audio.map((a) => [a.assetId, a.inMs, a.outMs]);
const order = (t: TimelineV2) => t.segments[0]!.shots.map((s) => s.id.split(".")[0]);

describe("where the voice is", () => {
  test("a word's loose edges are drawn to the sound, and a rustle nobody said is not speech", () => {
    expect(voicedSpans(JUNO, QUIET)).toEqual([[400, 640], [740, 980], [980, 1420], [4380, 4620], [4640, 4940], [4940, 5360]]);
  });
  test("a word stretched over a pause is said on its two sides; one said very softly is still said", () => {
    expect(voicedSpans([w("deep", 0, 3000)], [{ startMs: 500, endMs: 2500 }])).toEqual([[0, 500], [2500, 3000]]);
    expect(voicedSpans([w("psst", 1000, 1300)], [{ startMs: 500, endMs: 2500 }])).toEqual([[1000, 1300]]);
  });
  test("never measured: the word times as they are", () => {
    expect(voicedSpans(JUNO.slice(2, 4), undefined)).toEqual([[980, 1300], [3980, 4620]]);
  });
  test("quiet is measured against the clip's own loudness", () => {
    const pcm = new Float32Array(16_000 * 2).map((_, i) => (i < 16_000 ? 0.1 : 0.003) * Math.sin(i / 5));
    expect(quietIn(pcm, 16_000, -20)).toEqual([{ startMs: 1000, endMs: 2000 }]);
    expect(quietIn(pcm, 16_000, -45)).toEqual([]);
  });
});

describe("“trim the dead air”", () => {
  for (const said of ["trim the dead air", "cut the pauses", "remove silences", "remove the silences", "please cut out the long pauses", "trim the pauses and silences"]) {
    test(`“${said}” takes the long pause out of the middle too`, () => {
      const t = after(film, said);
      const [first, second] = t.audio.filter((a) => a.assetId === "clip-0000");
      // A quarter second is heard between the two lines, the crossfade counted in; no word is touched.
      const over = first!.startMs + (first!.outMs! - first!.inMs) - second!.startMs;
      expect(over).toBeGreaterThan(0);
      expect((first!.outMs! - 1420) + (4380 - second!.inMs) - over).toBe(250);
      expect(first!.outMs).toBeGreaterThan(1420);
      expect(second!.inMs).toBeLessThan(4380);
      expect(t.segments[0]!.shots[1]!.transitionIn.kind).toBe("crossfade");
      expect(order(t)).toEqual(["clip-0000", "clip-0000", "clip-0001"]);
    });
  }

  test("said again there is nothing left to take; of one end, the middle stays", () => {
    const t = after(film, "trim the dead air");
    expect(readClips(t, "trim the dead air")).toMatchObject({ ops: [], rest: "", nothing: expect.any(String) });
    expect(order(after(film, "trim the dead air at the start"))).toEqual(["clip-0000", "clip-0001"]);
  });

  test("with the voice of the next clip early, both are done", () => {
    const t = after(film, "trim the dead air, let Pim's voice start just before the cut");
    const pim = t.audio.find((a) => a.assetId === "clip-0001")!, shot = t.segments[0]!.shots.at(-1)!;
    expect(shot.startMs - pim.startMs).toBe(250);
    expect(order(t)).toEqual(["clip-0000", "clip-0000", "clip-0001"]);
  });
});

describe("a clip in pieces is still one clip to a person", () => {
  const cut = applyClipOps(film, readClips(film, "trim the dead air").ops);
  const once = played(cut);
  test("it moves whole, whichever way it is said", () => {
    for (const said of ["put pim's clip first", "put juno's clip last", "put the second clip first", "put the first clip at the end"]) {
      const t = after(cut, said);
      expect(order(t)).toEqual(["clip-0001", "clip-0000", "clip-0000"]);
      expect(played(t).filter(([a]) => a === "clip-0000")).toEqual(once.filter(([a]) => a === "clip-0000"));
    }
    expect(order(after(after(cut, "put pim's clip first"), "put juno's clip first"))).toEqual(["clip-0000", "clip-0000", "clip-0001"]);
  });
  test("a crossfade goes between clips, not inside one; a length is the whole clip's", () => {
    expect((readClips(cut, "add a crossfade").ops as ClipOpInput[]).map((o) => (o.op === "transition" ? o.into : ""))).toEqual(["clip-0001"]);
    const t = after(cut, "trim the juno clip to 2 seconds");
    const juno = t.segments[0]!.shots.filter((s) => s.id.startsWith("clip-0000"));
    expect(juno.at(-1)!.startMs + juno.at(-1)!.durationMs).toBe(2000);
  });
});
