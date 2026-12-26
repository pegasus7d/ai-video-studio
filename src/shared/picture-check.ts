import { join } from "node:path";
import { z } from "zod";
import { thumbs } from "@shared/cinemagraph.ts";

/**
 * What a look at a finished picture says, and what code makes of it (ADR 0036).
 *
 * The vision model only answers questions; whether an answer is a problem is decided
 * here, because a person in the picture is wrong in a film about ants and right in one
 * about Rome. A repeat of the shot before is measured, not asked: a model is not a
 * measuring instrument (ADR 0025).
 */
export const Problem = z.enum(["subject", "people", "text", "sameSubject", "duplicate"]);
export type Problem = z.infer<typeof Problem>;

export const PictureAnswer = z.object({
  /** What the picture shows, in a few words. */
  seen: z.string().min(1),
  /** The main subject the shot asks for. */
  asked: z.string().min(1),
  subject: z.boolean(),
  people: z.boolean(),
  text: z.boolean(),
  /** Only when a reference picture was shown. */
  sameSubject: z.boolean().optional(),
  /** Only when there was a shot before; measured. */
  duplicate: z.boolean().optional(),
});
export const PictureVerdict = PictureAnswer.extend({ problems: z.array(Problem) });
export type PictureAnswer = z.infer<typeof PictureAnswer>;
export type PictureVerdict = z.infer<typeof PictureVerdict>;

/** `plate`: the empty place behind a 3D subject (ADR 0033). It is meant to lack the film's animal, so no answer about a subject counts (ADR 0037). */
export function problemsOf(a: PictureAnswer, film: { noPeople: boolean; plate?: boolean | undefined }): Problem[] {
  const wrong: Record<Problem, boolean> = {
    subject: !a.subject && film.plate !== true, people: a.people && film.noPeople, text: a.text,
    // Counts only beside a wrong subject. Alone it flagged four good stills of 57 and no bad one (ADR 0036).
    sameSubject: a.sameSubject === false && !a.subject && film.plate !== true, duplicate: a.duplicate === true,
  };
  return Problem.options.filter((p) => wrong[p]);
}

/** One line a person can act on. */
export function sayProblems(v: PictureVerdict): string {
  const say: Record<Problem, string> = {
    subject: `asked for ${v.asked}, shows ${v.seen}`, people: "a person in a film without people",
    text: "lettering in the picture", sameSubject: "not the subject of the earlier shots", duplicate: "a repeat of the shot before",
  };
  return v.problems.map((p) => say[p]).join("; ");
}

/**
 * The prompt for the last retry: the subject first, then what a good picture HAS. Never
 * what it must not have — a model without a negative prompt draws what it is told of.
 */
export function reworded(prompt: string, v: Pick<PictureVerdict, "asked" | "problems">, plate = false): string {
  const has = (...p: Problem[]) => p.some((x) => v.problems.includes(x));
  return [
    !plate && has("subject", "sameSubject", "people") ? `${v.asked}, clearly visible as the main subject. ` : "",
    prompt,
    has("people") ? (plate ? ", only the empty landscape in frame" : ", only animals and their natural world in frame") : "",
    has("text") ? ", plain unmarked surfaces" : "",
    has("duplicate") ? ", seen from a new angle and a new distance" : "",
  ].join("");
}

/** Correlation of two 64x64 thumbnails above which the second repeats the first. */
export const DUPLICATE = 0.9;

/** 1 is the same picture whatever its brightness; 0 is unrelated. */
export function alike(a: Uint8Array, b: Uint8Array): number {
  const mean = (x: Uint8Array) => x.reduce((s, v) => s + v, 0) / x.length;
  const [ma, mb] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i]! - ma, b[i]! - mb];
    ab += x * y; aa += x * x; bb += y * y;
  }
  if (aa === 0 || bb === 0) return aa === bb ? 1 : 0;
  return ab / Math.sqrt(aa * bb);
}

export async function likeness(ffmpeg: string, a: string, b: string, workDir: string, name: string): Promise<number> {
  const [x, y] = await Promise.all([a, b].map((p, i) => thumbs(ffmpeg, p, join(workDir, `${name}-${i}.rgb`), 1)));
  return x?.[0] === undefined || y?.[0] === undefined ? 0 : alike(x[0], y[0]);
}
