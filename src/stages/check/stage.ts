import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { CheckIn, CheckOut } from "@stages/check/schema.ts";
import { ComposeOut } from "@stages/compose/schema.ts";
import { RenderOut } from "@stages/render/schema.ts";
import { VideoOut } from "@stages/video/schema.ts";

const indexOf = (id: string) => Number(/\d+/u.exec(id)?.[0]);

/** The finished film, measured (ADR 0056): one unit, because freezes, silence and loudness are the whole film's. */
export default defineStage<"check">({
  kind: "check",
  upstream: ["beats", "compose", "video", "render"],
  optional: ["video"],
  io: { in: CheckIn, out: CheckOut },

  async plan(upstream, ctx) {
    const one = (stage: string) => upstream.find((a) => a.stage === stage);
    const [beats, composed, rendered] = [one("beats"), one("compose"), one("render")];
    if (composed === undefined || rendered === undefined) throw new Error("check.plan: there is no finished film upstream");
    const about = new Map(beats === undefined ? [] : outOf(beats, BeatsOut).beats.map((b) => [b.index, b.shot?.about ?? b.text]));
    const clips = new Map(upstream.filter((a) => a.stage === "video").map((a) => [indexOf(a.unitId), outOf(a, VideoOut).clipPath]));

    // A beat's picture can be more than one shot of the timeline; the plan has one.
    const placed = new Map<number, { index: number; startMs: number; durationMs: number }>();
    let at = 0;
    for (const s of upgrade(outOf(composed, ComposeOut).timeline).segments.flatMap((g) => g.shots)) {
      const index = indexOf(s.id);
      const had = placed.get(index);
      placed.set(index, had === undefined ? { index, startMs: at, durationMs: s.durationMs } : { ...had, durationMs: had.durationMs + s.durationMs });
      at += s.durationMs;
    }
    const shots = [...placed.values()].map((p) => {
      const clipPath = clips.get(p.index);
      return clipPath === undefined ? p : { ...p, painted: { clipPath, about: about.get(p.index) ?? "the shot" } };
    });
    return [unit("check-0000", { videoPath: outOf(rendered, RenderOut).videoPath, shots }, ctx.seed)];
  },
});
