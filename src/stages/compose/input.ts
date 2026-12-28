import type { Edits } from "@core/edits.ts";
import type { Gesture } from "@core/timeline-character.ts";

/** Before and after a line heard over a still of an episode's scene (ADR 0056): what the shots of Episode 1 had. */
export const SCENE_AIR_MS = [600, 500] as const;

/** What the compose fold (`build.ts`) is given; split from it on the 200-line budget. */
export interface ComposeBeat {
  readonly index: number;
  readonly text: string;
  /** The narration, and its length. Absent: a character speaks in the clip, or nobody does (ADR 0044). */
  readonly audioAsset?: string | undefined;
  readonly audioDurationMs?: number | undefined;
  readonly imageAsset: string;
  /** More pictures for this beat; each gets its own shot inside it, the voice unmoved. */
  readonly moreImageAssets?: ReadonlyArray<string> | undefined;
  /** The same picture as the beat before (fewer pictures than beats): move it differently. */
  readonly held?: boolean | undefined;
  /** Word timings relative to the START of this beat's audio; without one, of its clip. */
  readonly words: ReadonlyArray<{ word: string; startMs: number; endMs: number }>;
  /** A character film only (`character.ts`): this beat's mouth track and the gesture named for it. */
  readonly mouth?: ReadonlyArray<readonly [number, number]> | undefined;
  readonly gesture?: Gesture | undefined;
  /** A shot of an episode's scene (ADR 0056): how long it is without a line, and the quiet before and after the one it has. */
  readonly seconds?: number | undefined;
  readonly airMs?: readonly [number, number] | undefined;
  /** This beat's image-to-video clip (ADR 0027, `animate.ts`) and how long it runs. */
  readonly animation?: { readonly assetId: string; readonly durationMs: number; /** A painted shot (ADR 0043). */ readonly frames?: number } | undefined;
}

export interface ComposeInput {
  readonly canvas: { width: number; height: number; fps: number };
  readonly beats: ReadonlyArray<ComposeBeat>;
  /** assetId -> path relative to the run workspace. */
  readonly assets: Readonly<Record<string, string>>;
  readonly seed?: number;
  /**
   * Edits applied INSIDE this fold, never to the Timeline it returns.
   *
   * The cursor below is the only thing keeping shots, narration offsets and caption
   * cues aligned. Lengthening a shot in the finished Timeline would leave its audio
   * and every later cue where they were, and the video would drift out of sync. So
   * `retime` and `cut` must change the cursor, which means they belong here.
   *
   * An edit naming a shot that no longer exists is ignored: beats renumber when the
   * script changes, and a stale edit should cost its own effect, not the whole run.
   */
  readonly edits?: Edits;
  /**
   * A music bed under the whole film.
   *
   * One track, not one per beat: a bed is continuous, and cutting it at every
   * image change is what makes a bed sound stitched. Absent means silence,
   * which is what every film here was until the check pointed out that six of
   * eight had no sound under the voice at all.
   */
  readonly bed?: { assetId: string; gainDb: number } | undefined;
  /**
   * A beat of picture before the first word.
   *
   * `captions.md`: a caption already on screen when the film starts reads as
   * part of the player rather than part of the film. The check calls it
   * `caption_at_zero` and it fired on every film this project has made. The
   * picture still starts at zero — the first frame is the thumbnail — the
   * VOICE starts late and the first shot is longer by the same amount.
   */
  readonly leadInMs?: number;
  /**
   * How long the last shot outlives its narration.
   *
   * `motion.md`: the film's final line holds at least two seconds, because it
   * is the one a viewer is still reading when the picture goes. Ours held 400
   * ms and then cut to black.
   */
  readonly tailMs?: number;
  /** The sound effects (ADR 0055, `sounds.ts`), in the order they were asked for; shots count from 0. */
  readonly sounds?: ReadonlyArray<{
    readonly assetId: string; readonly durationMs: number; readonly lufs: number; readonly loops: boolean;
    readonly first: number; readonly last: number; readonly atMs: number; readonly gainDb: number;
  }> | undefined;
  /** The rig the narrator is drawn as; absent, the film has no character and stays v1. */
  readonly character?: string | undefined;
}
