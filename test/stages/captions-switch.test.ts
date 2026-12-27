import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { Profile } from "@core/config/profile.schema.ts";
import { EditOp, foldLog } from "@core/edits.ts";
import { mergeEdits } from "@core/merge-edits.ts";
import type { RunContext } from "@core/run-context.ts";
import { captionsDrawn } from "@core/timeline-read.ts";
import { upgrade, withoutCaptions } from "@core/timeline-upgrade.ts";
import type { TimelineV1 } from "@core/timeline.ts";
import { makeContext } from "@pipeline/context.ts";
import { checkTimeline, timelineRules } from "@shared/film-check/timeline.ts";
import render from "@stages/render/stage.ts";

/** One switch for every film and every renderer: `captions`, off unless asked for. */
const full = { x: 0, y: 0, w: 1, h: 1 };
const film: TimelineV1 = {
  version: 1, canvas: { width: 1080, height: 1920, fps: 30 }, assets: { img: "i.png", nar: "n.wav" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [{ id: "shot-0000", assetId: "img", startMs: 0, durationMs: 4000, from: full, to: { x: 0, y: 0, w: 0.8, h: 0.8 } }],
    captions: [{ text: "hello", startMs: 0, endMs: 300 }],
  }],
  audio: [{ id: "nar", assetId: "nar", role: "narration", startMs: 0, gainDb: 0 }],
};
const planned = async (out: object) => {
  const units = await render.plan([{ stage: "compose", unitId: "compose-0000", out: { timelinePath: "t.json", timeline: film, ...out } } as never], { seed: 0, paramsFor: () => ({}) } as unknown as RunContext);
  return units[0]!.input.timeline;
};
const profile = (over: object = {}) => Profile.parse({ id: "p", route: {}, providers: {}, ...over });
const request = (p: Profile, edits = foldLog([])) => makeContext({
  db: {} as never, profile: p, runId: "r", projectId: "p", format: { id: "short", canvas: film.canvas, container: "mp4" },
  workDir: "w", artifactsDir: "a", seed: 0, topic: "t", targetMinutes: 1, edits,
}, { stage: () => "", provider: () => "", note: () => {} }).request;
const show = (v: "on" | "off") => EditOp.parse({ op: "captions", show: v });

describe("captions: on | off", () => {
  test("off for every recipe, unless it says on", () => {
    expect(profile().captions).toBe("off");
    expect(profile({ captions: "on" }).captions).toBe("on");
    for (const f of readdirSync("profiles").filter((n) => n.endsWith(".yaml"))) {
      expect([f, Profile.parse(parse(readFileSync(`profiles/${f}`, "utf8"))).captions]).toEqual([f, "off"]);
    }
  });

  test("the person's word beats the recipe's, and the last word wins across renders", () => {
    expect(request(profile()).captions).toBe("off");
    expect(request(profile(), foldLog([show("on")])).captions).toBe("on");
    expect(request(profile({ captions: "on" }), foldLog([show("off")])).captions).toBe("off");
    const on = foldLog([show("on")]);
    expect(mergeEdits(on, foldLog([{ op: "cut", shot: "shot-0001" }])).showCaptions).toBe("on");
    expect(mergeEdits(on, foldLog([show("off")])).showCaptions).toBe("off");
  });

  test("off: the renderer is handed no words, and nothing else about the film moves", async () => {
    const off = await planned({ captions: "off" });
    expect(off).toEqual({ ...film, segments: [{ ...film.segments[0]!, captions: [] }] });
    expect(await planned({ captions: "on" })).toEqual(film);
    const v2 = withoutCaptions(upgrade(film));
    expect(v2.version === 2 && v2.segments[0]!.captions.cues).toEqual([]);
  });

  test("a film composed before the switch keeps the captions it was drawn with", async () => {
    expect(await planned({})).toEqual(film);
    expect(captionsDrawn({ timeline: film })).toBe(true);
    expect(captionsDrawn({ timeline: film, captions: "off" })).toBe(false);
  });

  test("captions nobody sees are not judged, and are not called fine either", () => {
    const rules = (drawn: boolean) => checkTimeline(film, drawn).map((f) => f.rule);
    expect(rules(true)).toEqual(expect.arrayContaining(["last_line_short", "caption_at_zero"]));
    expect(rules(false).filter((r) => /caption|last_line/u.test(r))).toEqual([]);
    expect(timelineRules(false)).not.toContain("last_line_short");
    expect(timelineRules(false)).toContain("repeats_itself");
  });
});
