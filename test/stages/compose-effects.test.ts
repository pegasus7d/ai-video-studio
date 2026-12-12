import { describe, expect, test } from "bun:test";
import { ClipOp } from "@core/clip-ops.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import { withEffects } from "@shared/effects.ts";
import { checkEffects } from "@shared/film-check/effects.ts";
import type { LandmarkTracks, TrackFrame } from "@shared/tracks.ts";

/**
 * `effect` in compose (plan 07 §4.7, S13, ADR 0025): a reactive block on a clip
 * becomes the matte sandwich — its behind half, the person (the clip through its
 * matte), its front half — bound to the clip's own tracks by code.
 */
const canvas = { width: 320, height: 180, fps: 30 };
const film = buildFootage({ canvas, assets: { "clip-0000": "a.mp4", "clip-0001": "b.mp4" }, clips: [
  { assetId: "clip-0000", durationMs: 3000, hasAudio: false },
  { assetId: "clip-0001", durationMs: 4000, hasAudio: false },
] });
const analysis = { "clip-0001": { landmarks: "a/l.json", matte: "a/m.mkv" } };
const edits = [ClipOp.parse({ op: "effect", block: "star-particles", clip: "clip-0001", fromMs: 500, seconds: 2, params: { count: 50 } })];
const overlays = (t: TimelineV2) => t.segments[0]!.overlays;

describe("withEffects", () => {
  test("an effect is the sandwich: behind, the person through its matte, front — on the clip's time", () => {
    const t = withEffects(film, edits, analysis) as TimelineV2;
    expect(overlays(t).map((e) => [e.kind, e.z, e.startMs, e.durationMs])).toEqual([
      ["block", 10, 3500, 2000], ["video", 11, 3500, 2000], ["block", 12, 3500, 2000]]);
    const [behind, person, front] = overlays(t);
    expect([behind, front].map((e) => e?.kind === "block" && e.layer)).toEqual(["behind", "front"]);
    expect(person).toMatchObject({ kind: "video", assetId: "clip-0001", inMs: 500, matte: "matte-clip-0001", keepAudio: false });
    expect(behind).toMatchObject({ tracks: { hand: "landmarks-clip-0001" }, tracksInMs: 500, params: { count: 50 } });
    expect(t.assets).toMatchObject({ "landmarks-clip-0001": "a/l.json", "matte-clip-0001": "a/m.mkv" });
  });

  test("a clip with a camera path locks the effect to the scene: its `scene` slot names the path (S14)", () => {
    const t = withEffects(film, edits, { "clip-0001": { ...analysis["clip-0001"], camera: "a/c.json" } }) as TimelineV2;
    expect(overlays(t)[0]).toMatchObject({ tracks: { hand: "landmarks-clip-0001", scene: "camera-clip-0001" } });
    expect(t.assets).toMatchObject({ "camera-clip-0001": "a/c.json" });
    // No path: no `scene` slot, so the bake draws it in screen space.
    const plain = overlays(withEffects(film, edits, analysis) as TimelineV2)[0];
    expect(plain?.kind === "block" && Object.keys(plain.tracks)).toEqual(["hand"]);
  });

  test("a film with no effect is the film it was", () => {
    expect(withEffects(film, [], analysis)).toBe(film);
  });

  test("a clip with no matte gets one undivided layer; the rule says why", () => {
    const t = withEffects(film, edits, { "clip-0001": { landmarks: "a/l.json" } }) as TimelineV2;
    expect(overlays(t).map((e) => e.kind)).toEqual(["block"]);
    const findings = checkEffects(t, () => tracks([]), () => undefined);
    expect(findings.map((f) => f.rule)).toContain("track_unresolved");
  });
});

const frame = (tMs: number, face?: [number, number, number, number]): TrackFrame => ({
  tMs, status: "unresolved", reason: "no hand", hands: [], ...(face === undefined ? {} : { face }) });
const tracks = (frames: TrackFrame[]): LandmarkTracks => ({ fps: 10, width: 320, height: 180, frames });

describe("checkEffects", () => {
  const t = withEffects(film, edits, analysis) as TimelineV2;
  const steady = { fps: 10, coverage: Array.from({ length: 40 }, () => 0.3) };

  test("a hand never found in the effect's window is `track_unresolved`, with the share", () => {
    const f = checkEffects(t, () => tracks(Array.from({ length: 40 }, (_, i) => frame(i * 100))), () => steady);
    const hit = f.find((x) => x.rule === "track_unresolved" && x.measured["unresolved"] !== undefined);
    expect(hit?.measured["unresolved"]).toBe(1);
  });

  test("an effect that follows the camera says so when it cannot: no path, or the camera lost in its window (S14)", () => {
    const unlocked = checkEffects(t, () => tracks([]), () => steady).filter((x) => x.rule === "track_unresolved");
    expect(unlocked.map((x) => x.message).join(" ")).toMatch(/screen space/u);
    const lost = { fps: 10, width: 320, height: 180, frames: Array.from({ length: 40 }, (_, i) => (i < 15
      ? { tMs: i * 100, status: "measured", anchorMs: 0, anchorToFrame: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }
      : { tMs: i * 100, status: "unresolved", reason: "matches do not fit one plane" })) };
    const withCam = withEffects(film, edits, { "clip-0001": { ...analysis["clip-0001"], camera: "a/c.json" } }) as TimelineV2;
    const read = (id: string) => (id.startsWith("camera") ? lost : tracks([]));
    const hit = checkEffects(withCam, read, () => steady).find((x) => x.rule === "track_unresolved" && x.measured["cameraLost"] !== undefined);
    // The window is 500-2500 ms; the camera is lost from 1500 ms: half of it.
    expect(hit?.measured["cameraLost"]).toBeCloseTo(0.5, 1);
  });

  test("a matte whose coverage jumps frame to frame is `matte_flicker`", () => {
    const jumpy = { fps: 10, coverage: Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 0.2 : 0.5)) };
    expect(checkEffects(t, () => tracks([]), () => jumpy).map((x) => x.rule)).toContain("matte_flicker");
    expect(checkEffects(t, () => tracks([]), () => steady).map((x) => x.rule)).not.toContain("matte_flicker");
  });

  test("front stars over more than half the face is `effect_over_face`", () => {
    const dense = [ClipOp.parse({ op: "effect", block: "star-particles", clip: "clip-0001", fromMs: 500, seconds: 2,
      params: { count: 400, front: 1, size: 0.03 } })];
    const face = Array.from({ length: 40 }, (_, i) => frame(i * 100, [0.3, 0.2, 0.4, 0.5]));
    const over = checkEffects(withEffects(film, dense, analysis) as TimelineV2, () => tracks(face), () => steady);
    expect(over.map((x) => x.rule)).toContain("effect_over_face");
    const sparse = checkEffects(t, () => tracks(face), () => steady);
    expect(sparse.map((x) => x.rule)).not.toContain("effect_over_face");
  });
});

describe("resolvedTracks", () => {
  test("a clip's analysis counts only when it measured something", async () => {
    const { resolvedTracks } = await import("@shared/effects.ts");
    const art = (stage: string, unitId: string, measured: number) => ({ stage, unitId, status: "ok",
      out: (stage === "landmarks"
        ? { tracksPath: "t.json", fps: 10, frames: 10, measured, width: 1, height: 1, loadMs: 0, peakMemoryGB: 0 }
        : { maskPath: "m.mkv", coverage: [], fps: 10, frames: 10, measured, width: 1, height: 1, loadMs: 0, peakMemoryGB: 0 }) });
    const got = resolvedTracks([art("landmarks", "landmarks-0000", 4), art("matte", "matte-0000", 0), art("matte", "matte-0001", 3)] as never);
    expect([...got.entries()].map(([k, v]) => [k, [...v]])).toEqual([["clip-0000", ["landmarks"]], ["clip-0001", ["matte"]]]);
  });
});

describe("the page's bake", () => {
  test("a sandwiched block reads its clip's hand track from the asset store, and each half draws only its own stars", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { toCompositionV2 } = await import("@shared/composition/v2.ts");
    const dir = mkdtempSync(join((await import("node:os")).tmpdir(), "avs-bake-page-"));
    // A hand sitting in the middle of the frame for the whole clip.
    const hand = { side: "R", sideFrom: "pose", score: 1, points: Array.from({ length: 21 }, () => [0.5, 0.5]) };
    writeFileSync(join(dir, "l.json"), JSON.stringify({ fps: 10, width: 320, height: 180,
      frames: Array.from({ length: 40 }, (_, i) => ({ tMs: i * 100, status: "measured", hands: [hand] })) }));
    const t = withEffects(film, edits, { "clip-0001": { landmarks: "l.json", matte: "m.mkv" } }) as TimelineV2;
    const mounts = (html: string) => [...html.matchAll(/__blocks\["star-particles"\]\(.*?(\{"fps".*?\})\);/gu)]
      .map((m) => JSON.parse(m[1]!) as { xy: number[][] });
    const [behind, front] = mounts(toCompositionV2(t, { assetBase: `file://${dir}` }));
    expect(behind!.xy[0]!.length + front!.xy[0]!.length).toBe(2 * 50);
    const untracked = withEffects(film, edits, { "clip-0001": { matte: "m.mkv" } }) as TimelineV2;
    const [still] = mounts(toCompositionV2(untracked, { assetBase: `file://${dir}` }));
    expect(behind!.xy.at(-1)).not.toEqual(still!.xy.at(-1));
  });
});
