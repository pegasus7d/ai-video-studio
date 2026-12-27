import { describe, expect, test } from "bun:test";
import music from "@stages/music/stage.ts";
import { buildTimeline } from "@stages/compose/build.ts";

/**
 * One bed for the whole film.
 *
 * `film_silent` fired on six of eight real films and the IR has carried
 * `role: "music"` since it was written, with nothing ever producing one.
 * `sound.md`: "the viewer notices a silent one before any frame."
 */
describe("music stage", () => {
  test("waits for the narration, because the bed must be as long as the voice", () => {
    // Planning from the script's word count would guess, and a bed that ends
    // before the voice does is worse than no bed.
    expect(music.kind).toBe("music");
    expect(music.upstream).toEqual(["tts", "ingest", "beats"]);
  });

  test("a shot of a talking film in which nobody speaks has no recording, and the bed plays through it", async () => {
    const shot = (talk: object) => ({ prompt: "p", about: "a", refs: ["/r.jpg"], talk });
    const beats = [{ index: 0, text: "Hi.", shot: shot({ voice: "af_sky" }) }, { index: 1, text: "looks", shot: shot({}) }];
    const [u] = await music.plan([{ stage: "beats", unitId: "beats-0000", out: { beats } }, { stage: "tts", unitId: "tts-0000", out: { durationMs: 2000 } }] as never, { seed: 0 } as never);
    expect(u?.input.durationMs).toBe(2000 + 2000 + 2300);
  });

  test("one unit for the film, not one a beat", async () => {
    const units = await music.plan(
      [
        { stage: "tts", unitId: "tts-0000", out: { durationMs: 2000 } },
        { stage: "tts", unitId: "tts-0001", out: { durationMs: 3000 } },
      ] as never,
      { seed: 0 } as never,
    );
    expect(units).toHaveLength(1);
    // The narration plus compose's 300 ms lead-in and 2 s tail.
    expect(units[0]?.input.durationMs).toBe(5000 + 2300);
  });

  test("the bed is as long as the film, tail included: the last 2 s are not silent (quality plan 2, F4)", async () => {
    const tts = [2000, 3000];
    const [u] = await music.plan(tts.map((durationMs, i) => ({ stage: "tts", unitId: `tts-000${i}`, out: { durationMs } })) as never, { seed: 0 } as never);
    const film = buildTimeline({
      canvas: { width: 1080, height: 1920, fps: 30 }, assets: { i0: "i0.png", i1: "i1.png", a0: "a0.wav", a1: "a1.wav" }, leadInMs: 300, tailMs: 2000,
      beats: tts.map((audioDurationMs, index) => ({ index, text: "t", imageAsset: `i${index}`, audioAsset: `a${index}`, audioDurationMs, words: [] })),
    } as never);
    expect(u?.input.durationMs).toBe(film.segments[0]!.durationMs);
  });

  test("no narration, no bed — a drone over silence is a different product", async () => {
    const units = await music.plan([] as never, { seed: 0 } as never);
    expect(units).toEqual([]);
  });

  test("sits far under the voice", async () => {
    // sound.md: music under a voice is about 0.14, which is -17 dB.
    const units = await music.plan(
      [{ stage: "tts", unitId: "tts-0000", out: { durationMs: 4000 } }] as never,
      { seed: 0 } as never,
    );
    expect(units[0]?.input.gainDb).toBe(-17);
  });

  const footage = (clips: unknown[]) => music.plan(
    [{ stage: "ingest", unitId: "ingest-0000", out: { durationMs: 7000 } }, { stage: "ingest", unitId: "ingest-0001", out: { durationMs: 20_000 } }] as never,
    { seed: 0, request: { edits: { shots: {}, captions: {}, clips } } } as never);

  test("a footage film has music only when it was asked for, long enough for its clips and in the mood said", async () => {
    expect(await footage([])).toEqual([]);
    expect(await footage([{ op: "music", on: true }, { op: "music", on: false }])).toEqual([]);
    expect((await footage([{ op: "music", on: true, mood: "tense" }]))[0]?.input).toMatchObject({ durationMs: 27_000, mood: "tense" });
  });

  test("slow motion lengthens the bed; a trim or a new level does not make another", async () => {
    const on = { op: "music", on: true } as const;
    expect((await footage([on, { op: "speed", clip: "clip-0000", rate: 0.5 }]))[0]?.input.durationMs).toBe(54_000);
    const plain = (await footage([on]))[0]?.inputHash;
    expect((await footage([on, { op: "trim", clip: "clip-0000", edge: "end", toMs: 5000 }, { ...on, gainDb: -6 }]))[0]?.inputHash).toBe(plain!);
  });
});
