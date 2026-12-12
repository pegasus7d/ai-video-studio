import { z } from "zod";

/**
 * What the film check can see, and the numbers it judges against.
 *
 * Nothing in this project measured its own output before this. The only
 * detector of "it does not look good" was the person watching, so every
 * diagnosis between their messages was a guess — and the guesses were wrong
 * twice in one afternoon. A harness without measurement cannot improve
 * anything on purpose.
 *
 * Every threshold is HyperFrames' published number where they have one, cited
 * below, and marked "ours" where it is not. They live in one object because
 * the spec (`Direction`, slice D2) and the check must not be able to disagree:
 * when the Direction lands this object becomes its defaults, which is a rename
 * rather than a rewrite.
 */
export const FilmRule = z.enum([
  // Over Timeline v1, today.
  "shot_overlong", "move_imperceptible", "move_lurch", "dead_stretch",
  "caption_flash", "caption_overfull", "caption_at_zero", "last_line_short",
  "first_frame_empty", "blank_span", "film_silent", "repeats_itself",
  // Over the composition HTML, today.
  "text_below_floor", "look_missing",
  // Over what the page draws (`source: "pixels"`, plan 07 S3).
  "text_clipped", "text_off_frame", "text_overlap", "low_contrast",
  // Over a demo's blocks in IR v2 (plan 07 S8; `film-check/demo.ts`).
  "zoom_off_target", "cursor_size",
  // Over a footage film's effects and the tracks they follow (plan 07 S13; `film-check/effects.ts`).
  "effect_over_face", "track_unresolved", "matte_flicker",
  // Over a character film's captions and narrator (`film-check/narrator.ts`).
  "caption_over_narrator",
  // Needs IR v2. Reported as `info`, never as a fault, so the list stays honest
  // about what it cannot yet see.
  "monotone_seams", "nothing_new",
]);
export type FilmRule = z.infer<typeof FilmRule>;

/**
 * What a check knows about one rule. `not_run` is never `passed`: "nothing failed"
 * and "nothing was looked at" are different claims, and a loop that cannot tell
 * them apart declares a film it never saw finished.
 */
export const Evidence = z.enum(["passed", "failed", "not_run"]);
export type Evidence = z.infer<typeof Evidence>;

/** Every rule a source looked at: fired is `failed`, silent is `passed`, the rest `not_run`. */
export function evidenceOf(
  ran: ReadonlyArray<FilmRule>, findings: ReadonlyArray<{ rule: FilmRule }>,
): Record<FilmRule, Evidence> {
  const fired = new Set(findings.map((f) => f.rule));
  return Object.fromEntries(FilmRule.options.map((r) => [r,
    fired.has(r) ? "failed" : ran.includes(r) ? "passed" : "not_run"])) as Record<FilmRule, Evidence>;
}

/** `Level` is taken in `cli/finding.ts`; this is the film's own ranking. */
export const FilmLevel = z.enum(["P0", "P1", "P2", "info"]);
export type FilmLevel = z.infer<typeof FilmLevel>;

export const FilmFinding = z.strictObject({
  rule: FilmRule,
  level: FilmLevel,
  atMs: z.number().int().min(0),
  shot: z.string().optional(),
  /** The numbers, always — a finding without them is an opinion. */
  measured: z.record(z.string(), z.number()),
  floor: z.record(z.string(), z.number()),
  /** `t=4.2s · shot-0003 · problem → change`, their review line format. */
  message: z.string().min(1),
  /** Pixel findings only: which element, and where it was drawn, in canvas px. */
  element: z.string().optional(),
  box: z.strictObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
    .optional(),
});
export type FilmFinding = z.infer<typeof FilmFinding>;

/**
 * Thresholds. Cited where they are HyperFrames', marked ours where they are not.
 */
export const THRESHOLDS = {
  shots: {
    /** film.md: a scene is about 19 words, which is ~9 s of narration. */
    maxShotMs: 9000,
    /** film.md: at most two scenes may reach 26 words, ~12 s. */
    hardShotMs: 12_000,
    /** craftAudit: a stretch with nothing changing. */
    deadStretchMs: 3000,
  },
  motion: {
    /**
     * ours, and calibrated against two observations rather than taste.
     *
     * A 12% push across a fifteen-second shot is 15.4 px/s at 1920 — the user
     * watched exactly that and called it a slideshow, so the floor has to sit
     * above it. `paceFor` targets 0.022 of the frame a second, which is ~42
     * px/s, so 20 leaves the generator a wide margin and still catches
     * everything anyone has called static.
     */
    minPxPerSecond: 20,
    /** ours: "a 30% push across two seconds is a lurch". */
    maxPxPerSecond: 160,
  },
  /** What the film SAYS, as distinct from how long it shows it. */
  narration: {
  /**
   * How alike two shots' narration may be before one is a repeat of the other.
   *
   * Ours, and calibrated on a real failure rather than taste: a 14-shot film about
   * Mallory and Irvine had four pairs saying the same thing twice — 88%, 96%, 71%
   * and 83% alike. 0.65 catches all four. Two shots about one subject that genuinely
   * add something score well below it; "the lighthouse guides ships" against "ships
   * guide the lighthouse" is 0.67 by word-set and 0.33 by subsequence, which is why
   * the measure is a subsequence.
   */
  maxSimilarity: 0.65,
  },

  captions: {
    /** craftAudit: 0.4 s for two words or fewer. */
    shortLineMs: 400,
    /** craftAudit: 0.75 × (0.5 s + 0.3 s a word). */
    holdBaseMs: 500,
    holdPerWordMs: 300,
    holdFraction: 0.75,
    /** captions.md: 4-6 words reads calm. */
    maxWords: 6,
    /** ours. */
    maxChars: 42,
    /** captions.md: a caption at 0 s looks like it was always there. */
    startFloorMs: 100,
    /** motion.md: the film's last line holds at least 2 s. */
    lastLineMs: 2000,
  },
  film: {
    /** craftAudit: a film over 15 s with no sound. */
    silentMs: 15_000,
    /** craftAudit: text under 2.6% of the short side. */
    typeFloorFraction: 0.026,
  },
} as const;

const RANK: Record<FilmLevel, number> = { P0: 0, P1: 1, P2: 2, info: 3 };

/** Worst first: the first line should be the one to fix. */
export function ranked(findings: ReadonlyArray<FilmFinding>): FilmFinding[] {
  return [...findings].sort((a, b) => RANK[a.level] - RANK[b.level] || a.atMs - b.atMs);
}

/** `t=4.2s · shot-0003 · problem → change` */
export function line(atMs: number, where: string | undefined, problem: string, change: string): string {
  const at = `t=${(atMs / 1000).toFixed(1)}s`;
  return `${at}${where === undefined ? "" : ` · ${where}`} · ${problem} → ${change}`;
}

/** Their regex, so both checks count a line the same way. */
export function readingWords(text: string): number {
  return text.trim().split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
