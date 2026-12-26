import { describe, expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { motionPrompt } from "@shared/animate.ts";
import stage from "@stages/video/stage.ts";

/**
 * Image-to-video (ADR 0027): one unit for each beat the animate level picks, from that
 * beat's still and image prompt, as long as its narration plus the film's breath.
 */
describe("video stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("video");
    expect(stage.upstream).toEqual(["beats", "image", "tts", "motion"]);
  });

  const beats = [0, 1, 2].map((index) => ({ index, text: `beat ${index}`, imagePrompt: `a harbour at dawn ${index}` }));
  const upstream = [
    { stage: "beats", unitId: "beats-0000", out: { beats } },
    ...[0, 1, 2].map((i) => ({ stage: "image", unitId: `image-000${i}`, out: { imagePath: `/i/${i}.png`, width: 1280, height: 704 } })),
    ...[0, 1, 2].map((i) => ({ stage: "tts", unitId: `tts-000${i}`, out: { audioPath: `/a/${i}.wav`, durationMs: 4000 + i, sampleRate: 24000 } })),
  ] as never;
  const notes: string[] = [];
  const ctx = (animate: string, shots: Record<string, unknown> = {}) =>
    ({ seed: 10, report: (_u: string, m: string) => notes.push(m), request: { animate, edits: { shots, captions: {} }, canvas: { width: 1920, height: 1080, fps: 30 } } }) as never;

  test("hero: the opening beat only", async () => {
    const units = await stage.plan(upstream, ctx("hero"));
    expect(units.map((u) => u.unitId)).toEqual(["video-0000"]);
    const input = units[0]!.input;
    expect(input.imagePath).toBe("/i/0.png");
    expect(input.prompt).toBe(motionPrompt("a harbour at dawn 0"));
    expect(input.prompt.startsWith("a harbour at dawn 0. ")).toBe(true);
    // The narration plus the lead-in and the tail, so the clip covers the first and last shot whole.
    expect(input.durationMs).toBe(4000 + 2300);
    expect([input.width, input.height]).toEqual([1920, 1080]);
  });

  test("a fallback beat gets no clip: it keeps its still and camera move, unless a shot marks it", async () => {
    const fb = [
      { stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 2 ? { ...b, fallback: true } : b)) } },
      ...(upstream as unknown as unknown[]).slice(1),
    ] as never;
    expect((await stage.plan(fb, ctx("all"))).map((u) => u.unitId)).toEqual(["video-0000", "video-0001"]);
    expect((await stage.plan(fb, ctx("all", { "shot-0002": { animate: true } }))).map((u) => u.unitId)).toContain("video-0002");
  });

  test("all: every beat; off: none", async () => {
    expect((await stage.plan(upstream, ctx("all"))).map((u) => u.unitId)).toEqual(["video-0000", "video-0001", "video-0002"]);
    expect(await stage.plan(upstream, ctx("off"))).toEqual([]);
  });

  test("a marked shot joins the hero, and the hero's unit is unchanged by it — only the new shot is made", async () => {
    const before = await stage.plan(upstream, ctx("hero"));
    const after = await stage.plan(upstream, ctx("hero", { "shot-0002": { animate: true } }));
    expect(after.map((u) => u.unitId)).toEqual(["video-0000", "video-0002"]);
    expect(after[0]!.input).toEqual(before[0]!.input);
    expect(after[0]!.seed).toBe(before[0]!.seed);
  });

  test("one clip per picture: beats sharing a picture share a unit, as long as the longest of them", async () => {
    const shared = [
      { stage: "beats", unitId: "beats-0000", out: { beats } },
      ...[0, 1, 2].map((i) => ({ stage: "image", unitId: `image-000${i}`, out: { imagePath: `/i/${i}.png`, width: 1280, height: 704, source: i === 1 ? "b" : "a" } })),
      ...[0, 1, 2].map((i) => ({ stage: "tts", unitId: `tts-000${i}`, out: { audioPath: `/a/${i}.wav`, durationMs: 4000 + i, sampleRate: 24000 } })),
    ] as never;
    const units = await stage.plan(shared, ctx("all"));
    expect(units.map((u) => u.unitId)).toEqual(["video-0000", "video-0001"]);
    expect(units[0]!.input.durationMs).toBe(4002 + 2300);
  });

  test("the motion prompt leaves out the look the beats stage appended to the image prompt", async () => {
    const styled = [{ stage: "beats", unitId: "beats-0000", out: { beats: [{ index: 0, text: "t", imagePrompt: "a harbour at dawn. moody film look", style: "moody film look" }] } },
      ...(upstream as unknown as unknown[]).filter((a) => (a as { stage: string }).stage !== "beats")] as never;
    const [u] = await stage.plan(styled, ctx("hero"));
    expect(u!.input.prompt).toBe(motionPrompt("a harbour at dawn"));
  });

  test("a picture where nothing moves on its own gets no clip; a shot marked to animate still does", async () => {
    const still = [...(upstream as unknown as unknown[]),
      { stage: "motion", unitId: "motion-0001", out: { moves: false, what: "" } },
      { stage: "motion", unitId: "motion-0002", out: { moves: false, what: "" } }] as never;
    expect((await stage.plan(still, ctx("all"))).map((u) => u.unitId)).toEqual(["video-0000"]);
    // The estimate, once checked, counts only the pictures that will animate.
    expect(notes.at(-1)).toBe("animating 1 of 3 pictures — about +8 min (estimate)");
    expect((await stage.plan(still, ctx("all", { "shot-0002": { animate: true } }))).map((u) => u.unitId)).toEqual(["video-0000", "video-0002"]);
  });

  test("a repainted shot (ADR 0039) is made at any level, asked in the kit's words, and Wan does not get the opening too", async () => {
    const world = { shot: "rest", motion: "An eagle turns its head" };
    const u = [{ stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 0 ? { ...b, world } : b)) } }, ...(upstream as unknown as unknown[]).slice(1)] as never;
    for (const level of ["off", "hero"]) {
      const units = await stage.plan(u, ctx(level));
      expect(units.map((x) => [x.unitId, x.input.world, x.input.prompt])).toEqual([["video-0000", "rest", "An eagle turns its head"]]);
      expect("subject" in units[0]!.input).toBe(false);
    }
  });

  describe("a shot with a 3D subject (ADR 0033)", () => {
    const subject = { asset: "bird", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" };
    const cast = (over: object = {}) => [
      { stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 2 ? { ...b, subject } : b)) } },
      ...(upstream as unknown as Array<{ stage: string; unitId: string; out: object }>).slice(1).map((a) => (a.unitId === "image-0002" ? { ...a, out: { ...a.out, ...over } } : a)),
    ] as never;

    test("is made whatever the animate level: its picture is an empty place without it", async () => {
      for (const level of ["off", "hero", "all"]) {
        const units = await stage.plan(cast(), ctx(level));
        expect(units.find((u) => u.unitId === "video-0002")?.input.subject).toEqual(subject as never);
      }
      expect((await stage.plan(cast(), ctx("off"))).map((u) => u.unitId)).toEqual(["video-0002"]);
    });
    test("the other shots' input is what it was: no subject key, so their clips are reused", async () => {
      const [hero] = await stage.plan(cast(), ctx("hero"));
      expect(hero!.input).toEqual((await stage.plan(upstream, ctx("hero")))[0]!.input);
      expect("subject" in hero!.input).toBe(false);
    });
    test("hybrid-3d's motion budget (ADR 0037): one Wan clip at most, and none when the opening is cast", async () => {
      const level = (await loadProfile("profiles/hybrid-3d.yaml")).animate;
      const wan = async (u: never) => (await stage.plan(u, ctx(level))).filter((x) => x.input.subject === undefined).map((x) => x.unitId);
      expect(await wan(cast())).toEqual(["video-0000"]);
      const opening = [{ stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 0 ? { ...b, subject } : b)) } },
        ...(upstream as unknown as unknown[]).slice(1)] as never;
      expect(await wan(opening)).toEqual([]);
    });
    test("a supplied photograph never gets one drawn over it", async () => {
      expect(await stage.plan(cast({ source: "mine.jpg" }), ctx("off"))).toEqual([]);
    });
    test("a cut shot makes none", async () => {
      expect(await stage.plan(cast(), ctx("off", { "shot-0002": { cut: true } }))).toEqual([]);
    });
  });
});
