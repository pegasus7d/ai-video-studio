import { describe, expect, test } from "bun:test";
import stage from "@stages/judge/stage.ts";

/**
 * The picture judge as a recorded check (ADR 0036). A still the image stage already had
 * judged carries its verdict and is not asked again; a person's own picture never is.
 */
const beats = [0, 1, 2, 3].map((index) => ({ index, text: `beat ${index}`, imagePrompt: `an eagle ${index}. look`, style: "look" }));
const verdict = { seen: "an eagle", asked: "an eagle", subject: true, people: false, text: false, problems: [], attempts: 1 };
const image = (i: number, extra: object = {}) => ({ stage: "image", unitId: `image-000${i}`, out: { imagePath: `/i/${i}.png`, width: 720, height: 1280, ...extra } });
const upstream = [
  { stage: "beats", unitId: "beats-0000", out: { beats } },
  image(0, { judged: verdict }), image(1), image(2, { source: "/mine.jpg" }), image(3, { judged: verdict }),
  { stage: "video", unitId: "video-0003", out: { clipPath: "/v/3.mp4", durationMs: 4000 } },
] as never;
const ctx = (topic: string) => ({ seed: 5, request: { topic } }) as never;

describe("judge stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("judge");
    expect(stage.upstream).toEqual(["beats", "image", "video"]);
  });

  test("asks about an unjudged generated still, and the first and last frame of each clip", async () => {
    const units = await stage.plan(upstream, ctx("an eagle learning to fly"));
    expect(units.map((u) => u.unitId)).toEqual(["judge-0001", "judge-0003-first", "judge-0003-last"]);
    expect(units[0]!.input).toMatchObject({ path: "/i/1.png", at: "still", noPeople: true, prompt: "an eagle 1. look" });
    // A clip is held against the still it was made from.
    expect(units[1]!.input).toMatchObject({ path: "/v/3.mp4", at: "first", reference: "/i/3.png" });
  });

  test("a cast shot's plate and clip are looked at as a place: neither is asked for the subject", async () => {
    const cast = [{ stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 1 || b.index === 3
      ? { ...b, subject: { asset: "eagle", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" } } : b)) } },
      ...(upstream as unknown as unknown[]).slice(1)] as never;
    const units = await stage.plan(cast, ctx("an eagle learning to fly"));
    expect(units.map((u) => [u.unitId, u.input.plate, u.input.reference])).toEqual([
      ["judge-0001", true, undefined], ["judge-0003-first", true, undefined], ["judge-0003-last", true, undefined]]);
  });

  test("a film about people may show them", async () => {
    expect((await stage.plan(upstream, ctx("how the Romans built aqueducts")))[0]!.input.noPeople).toBe(false);
  });

  test("nothing upstream, nothing asked", async () => {
    expect(await stage.plan([], ctx("x"))).toEqual([]);
  });
});
