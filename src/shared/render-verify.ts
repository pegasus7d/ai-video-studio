import { existsSync } from "node:fs";
import { z } from "zod";
import type { Timeline } from "@core/timeline.ts";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { loudnessOf, probeFile } from "@shared/video-probe.ts";
import type { Evidence } from "@shared/film-check/rules.ts";

/**
 * Does the file match the film that was asked for?
 *
 * The expectation comes from the Timeline alone — it exists before any render, so it
 * cannot be bent to fit what came out. Then the file is decoded end to end and seeked
 * three times, because a header can claim forty seconds over a body that stops at
 * twelve: `probe_video` reads the header, and that is all it reads.
 */
export const RenderCheck = z.enum(["size", "fps", "duration", "audio", "decode", "seek"]);
export type RenderCheck = z.infer<typeof RenderCheck>;

export interface RenderExpectation {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationMs: number;
  /** The Timeline carries a track, so the file must carry sound that is not silence. */
  readonly audio: boolean;
}

export interface RenderVerdict {
  readonly path?: string;
  readonly expected: RenderExpectation;
  readonly evidence: Record<RenderCheck, Evidence>;
  readonly problems: string[];
  /** What a full pass here still does not establish. Never empty. */
  readonly remaining: string[];
}

/** ours: AAC priming and a muxer's rounding are tens of ms; a lost shot is seconds. */
export const DURATION_TOLERANCE_MS = 250;

const REMAINING = [
  "the pictures are the shots the Timeline names (no frame is compared to its source)",
  "captions are legible and inside the frame (check_film --source pixels)",
  "sound is in sync with the picture",
];

export function expectationOf(t: Timeline): RenderExpectation {
  const end = Math.max(0, ...t.segments.map((s) => s.startMs + s.durationMs));
  return { ...t.canvas, durationMs: end, audio: t.audio.length > 0 };
}

/** `openingMs`: what the film has before its story that the Timeline does not (ADR 0052). */
export async function verifyRender(t: Timeline, path: string | undefined, openingMs = 0): Promise<RenderVerdict> {
  const story = expectationOf(t);
  const expected = { ...story, durationMs: story.durationMs + openingMs };
  const evidence = Object.fromEntries(RenderCheck.options.map((c) => [c, "not_run"])) as
    Record<RenderCheck, Evidence>;
  const problems: string[] = [];
  const out = { expected, evidence, problems, remaining: REMAINING };
  if (path === undefined || !existsSync(path)) {
    problems.push(path === undefined ? "no rendered file recorded" : `no file at ${path}`);
    return out;
  }
  const judge = (check: RenderCheck, ok: boolean, why: string): void => {
    evidence[check] = ok ? "passed" : "failed";
    if (!ok) problems.push(`${check}: ${why}`);
  };

  const probe = await probeFile(path).catch((e: unknown) => e as Error);
  if (probe instanceof Error) {
    judge("decode", false, `the file cannot be read — ${probe.message}`);
    return { ...out, path };
  }
  judge("size", probe.width === expected.width && probe.height === expected.height,
    `${probe.width}x${probe.height}, asked for ${expected.width}x${expected.height}`);
  judge("fps", Math.abs(probe.fps - expected.fps) < 0.01,
    `${probe.fps.toFixed(2)} fps, asked for ${expected.fps}`);
  const off = probe.durationMs - expected.durationMs;
  judge("duration", Math.abs(off) <= DURATION_TOLERANCE_MS,
    `${(probe.durationMs / 1000).toFixed(2)}s, asked for ${(expected.durationMs / 1000).toFixed(2)}s`);
  if (!expected.audio) judge("audio", true, "");
  else if (!probe.hasAudio) judge("audio", false, "no audio stream, and the Timeline has sound");
  else judge("audio", !(await loudnessOf(path)).silent, "the audio stream is digital silence");

  const bin = (await resolveFfmpeg()).path;
  const full = await runCommand(bin, ["-v", "error", "-i", path, "-f", "null", "-"]);
  const errors = full.stderr.trim().split("\n").filter(Boolean);
  judge("decode", full.code === 0 && errors.length === 0,
    `${errors.length} decode errors, first: ${errors[0] ?? `exit ${full.code}`}`);

  const missed: number[] = [];
  for (const at of [0.25, 0.5, 0.75].map((f) => (expected.durationMs * f) / 1000)) {
    const r = await runCommand(bin, ["-v", "error", "-ss", at.toFixed(3), "-i", path,
      "-frames:v", "1", "-an", "-f", "framemd5", "-"]);
    if (!r.stdout.split("\n").some((l) => l !== "" && !l.startsWith("#"))) missed.push(at);
  }
  judge("seek", missed.length === 0, `no frame at ${missed.map((s) => `${s.toFixed(1)}s`).join(", ")}`);
  return { ...out, path };
}
