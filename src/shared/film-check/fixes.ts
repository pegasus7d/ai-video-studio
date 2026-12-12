import type { ShotOp } from "@core/edits.ts";
import type { FilmFinding, FilmRule } from "@shared/film-check/rules.ts";

/**
 * The findings a machine can fix without asking anyone.
 *
 * Most of what the check reports has one obvious correction, and sending those to a
 * model is paying ten seconds and an 80% hit rate for arithmetic. "The last line
 * holds 480 ms and the floor is 2000" does not need judgement; it needs addition.
 * The model is for deciding WHICH of six faults matters, which is the part arithmetic
 * cannot do.
 *
 * Every rule is either in `fixFor` or in `NO_MECHANICAL_FIX` with a reason, and a
 * test holds that. A rule in neither is a rule nobody decided about — the kind of
 * omission that reads as "we fixed everything we could" when it means "we forgot".
 */
export interface ShotLike {
  readonly id: string;
  readonly durationMs: number;
}

/**
 * Why a finding has no op that fixes it. Each is a product gap, named, rather than
 * a silence — and three of these are the strongest argument for IR v2 on the list.
 */
export const NO_MECHANICAL_FIX: Partial<Record<FilmRule, string>> = {
  shot_overlong:
    "A shot's length IS its narration and speech cannot be trimmed, so the only op " +
    "that shortens it is cutting the whole shot — which loses what it said. The real " +
    "fix is revealing something inside the shot, which needs IR v2.",
  dead_stretch:
    "Same reason: nothing can be removed, only something added inside the shot.",
  caption_flash:
    "Fixed in the compose fold by the grouper, not by an op — a caption is not an " +
    "editable object in the IR.",
  caption_overfull: "The grouper's business, for the same reason.",
  caption_at_zero: "The fold's lead-in handles it; there is no op for the film's start.",
  first_frame_empty: "An empty first frame means a missing image, which is a redo, not an edit.",
  blank_span: "A gap means a missing shot. No op adds one.",
  repeats_itself:
    "Arithmetic finds the pair but cannot say WHICH of the two to cut: usually the " +
    "later one, but not when it is the better-written of the two, and cutting loses " +
    "its narration for good. This is the shape of thing the editor agent is for — " +
    "the check names the fault, a person or a director picks the shot.",
  film_silent:
    "A bed comes from the music stage, not from an edit: it is a profile that routes " +
    "`music: [none]`, or an attached track.",
  text_below_floor: "Type size is the composition's, not the Timeline's.",
  look_missing: "The grain and vignette layer is a render param, not an edit.",
  text_clipped: "Caption layout is the composition's; the line grouper, not an op, sets width.",
  text_off_frame: "Position is the composition's, not the Timeline's.",
  text_overlap: "Needs IR v2: two text elements on screen at once is an overlay.",
  low_contrast: "Colour is the composition's; the finding carries the colour that would pass.",
  monotone_seams: "Needs IR v2: a seam is not an object the Timeline has.",
  nothing_new: "Needs IR v2: overlays are not objects the Timeline has.",
  zoom_off_target: "No demo op yet: the fold already zooms as far as centring needs; a callout is the person's call.",
  cursor_size: "No demo op yet: the fold sets the cursor in range; only a hand-edited Timeline lands outside it.",
  effect_over_face: "Fewer stars in front, or smaller ones, is a param of the effect; which one is the person's call.",
  track_unresolved: "A measurement, not an edit: run analyze on the clip, or move the effect to where the hand is seen.",
  matte_flicker: "A measurement, not an edit: the other matte provider (sam2/tiny) is a profile line.",
};

/**
 * The rules `fixFor` handles. Declared rather than inferred: probing the function
 * with a synthetic finding says what it does with THAT finding, not what it covers.
 */
export const MECHANICAL = ["last_line_short", "move_imperceptible", "move_lurch"] as const;

/**
 * The op that would move a finding, where arithmetic settles it.
 *
 * Returns nothing rather than guessing: a finding naming a shot that no longer
 * exists is stale, and applying it to whatever shot is at that index now is how a
 * replayed edit lands on the wrong picture.
 */
export function fixFor(
  finding: FilmFinding,
  shots: ReadonlyArray<ShotLike>,
): ShotOp | undefined {
  switch (finding.rule) {
    case "last_line_short": {
      // The last shot holds until the line can be read. The shortfall is added to
      // what it already had, rather than set to a number from nowhere.
      const last = shots.at(-1);
      if (last === undefined) return undefined;
      // The floor is its OWN record, not a key in `measured` — the schema keeps what
      // was measured apart from what it is judged against, which is right, and an
      // earlier version of this read `measured.floorMs` and so silently fixed
      // nothing on a real film. The key name differs per rule (`lastLineMs`,
      // `minPxPerSecond`), so take the value rather than guessing the name.
      const floor = Object.values(finding.floor)[0] ?? 0;
      const shortfall = floor - (finding.measured["shownMs"] ?? 0);
      if (shortfall <= 0) return undefined;
      return {
        op: "retime", shot: last.id,
        seconds: Math.round((last.durationMs + shortfall) / 10) / 100,
      };
    }

    case "move_imperceptible": {
      // A move nobody can see becomes one they can. zoomIn travels furthest of the
      // presets, and over a long shot that is the whole difference between a film
      // and a slideshow.
      const shot = shots.find((s) => s.id === finding.shot);
      return shot === undefined ? undefined : { op: "motion", shot: shot.id, preset: "zoomIn" };
    }

    case "move_lurch": {
      // Calmed, not removed. A lurch is too MUCH travel; `still` is the one preset
      // guaranteed to be under any speed ceiling.
      const shot = shots.find((s) => s.id === finding.shot);
      return shot === undefined ? undefined : { op: "motion", shot: shot.id, preset: "still" };
    }

    default:
      return undefined;
  }
}
