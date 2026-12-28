import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import type { StageOut } from "@core/stage-kinds.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { contactSheet, levelTo, loudnessFault, measureFilm, SCENE_LUFS, sayFault } from "@shared/film-measure.ts";
import { judgeFor } from "@shared/judge-for.ts";
import { sayProblems } from "@shared/picture-check.ts";
import { probeFile } from "@shared/video-probe.ts";
import "@stages/check/schema.ts";

/**
 * A scene of an episode as it will be joined (ADR 0056): its sound brought to -16 LUFS, then measured for a picture that
 * stands still, black, silence and peaks. The picture judge looks at the last frame of each painted shot beside its plan;
 * a model's opinion is something to look at and never stops a film.
 */
export default defineProvider<"check", { lufs: number; judgeProvider: string }>({
  meta: {
    id: "ffmpeg/scene-check", stage: "check", backend: "ffmpeg",
    ramGB: 6, heavy: false, costPerUnit: 0, quality: 0.9, version: "1.0.0",
  },
  params: z.strictObject({
    lufs: z.number().min(-40).max(-5).default(SCENE_LUFS),
    /** Looks at the painted shots; empty: nobody does. */
    judgeProvider: z.string().default(""),
  }),
  isAvailable: async () => {
    try { await resolveFfmpeg(); return { ok: true }; } catch (err) { return { ok: false, reason: String(err) }; }
  },

  async *run(units, params, ctx) {
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const u of units) {
      const judge = u.input.shots.some((s) => s.painted !== undefined) ? await judgeFor(params.judgeProvider, ctx) : undefined;
      try {
        const videoPath = ctx.artifactPath("check", u.unitId, u.inputHash, "mp4");
        await mkdir(dirname(videoPath), { recursive: true });
        const before = await probeFile(u.input.videoPath);
        if (!before.hasAudio) throw new Error("the film has no sound at all");
        const level = await levelTo(ffmpeg, u.input.videoPath, videoPath, params.lufs, ctx.signal);
        const { durationMs } = await probeFile(videoPath);
        const shotAt = (atMs: number) => u.input.shots.find((s) => atMs >= s.startMs && atMs < s.startMs + s.durationMs)?.index;
        const findings: StageOut<"check">["findings"] = (await measureFilm(ffmpeg, videoPath, durationMs, ctx.signal)).map((f) => {
          // ffmpeg says a freeze from its first still frame, which can be the last moment of the shot before.
          const shot = shotAt(f.atMs + Math.min(200, f.ms / 2));
          return { level: "wrong" as const, atMs: f.atMs, ...(shot === undefined ? {} : { shot }), what: sayFault(f) };
        });
        const loud = loudnessFault(level, params.lufs);
        if (loud !== undefined) findings.push({ level: "wrong", atMs: 0, what: loud });
        for (const s of u.input.shots) {
          if (s.painted === undefined || judge === undefined) continue;
          const v = await judge.judge(`${u.unitId}-${s.index}`, { path: s.painted.clipPath, prompt: s.painted.about, at: "last" });
          if (v.problems.length > 0) findings.push({ level: "look", atMs: s.startMs, shot: s.index, what: `the plan says "${s.painted.about}"; it ends like this: ${sayProblems(v)}` });
        }
        const sheetPath = ctx.artifactPath("check", `${u.unitId}-frames`, u.inputHash, "jpg");
        await contactSheet(ffmpeg, videoPath, durationMs, sheetPath, ctx.signal);
        for (const f of findings) ctx.report(u.unitId, `${f.level} at ${(f.atMs / 1000).toFixed(1)} s: ${f.what}`);
        yield { unitId: u.unitId, ok: true, paths: [videoPath, sheetPath], out: {
          videoPath, durationMs, ...level, shots: u.input.shots.map(({ index, startMs, durationMs: long }) => ({ index, startMs, durationMs: long })), findings, sheetPath,
        } };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: err instanceof Error ? err.message : String(err) };
      } finally { await judge?.release(); }
    }
  },
});
