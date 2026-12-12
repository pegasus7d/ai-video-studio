import { TimelineV2, type Timeline, type TimelineV1 } from "@core/timeline.ts";
import type { Gesture } from "@core/timeline-character.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import type { ComposeInput } from "@stages/compose/build.ts";
import { presenterOverlays } from "@stages/compose/presenter.ts";

/**
 * The narrator, drawn (plan 07 §4.3): one character overlay across the film, on top
 * of the still film `buildTimeline` made — which it never moves, so captions, audio
 * and every edit stay where the cursor put them.
 *
 * Each beat's mouth track is shifted to where that beat's narration track starts, so
 * a cut or retimed beat carries its mouth with it. A gesture starts on its beat's cue
 * word. A model picked the gesture's NAME; where it lands is code's.
 */
// ponytail: one placement, low right, whatever the canvas; captions take the column left of it
// (`caption-zone.ts`), on every shape. A `layout` per format when a vertical film wants more room.
export const NARRATOR_FRAME = { x: 0.7, y: 0.28, w: 0.28, h: 0.72 };

/** The first word of four letters or more: a cheap stand-in for the stressed word. */
// ponytail: no stress model; the shot designer naming its cue word is the upgrade if this reads early.
const cueOf = (words: ComposeInput["beats"][number]["words"]) =>
  words.find((w) => (w.word.match(/\p{L}/gu)?.length ?? 0) >= 4) ?? words[0];

export function withCharacter(still: TimelineV1, input: ComposeInput): Timeline {
  if (input.character === undefined) return still;
  const film = upgrade(still);
  const seg = film.segments[0];
  if (seg === undefined) return still;
  const voiceAt = new Map(still.audio.filter((a) => a.role === "narration").map((a) => [a.id, a.startMs]));
  if (input.beats.some((b) => b.clipAsset !== undefined)) {
    return TimelineV2.parse({ ...film, segments: [{ ...seg, overlays: [...seg.overlays, ...presenterOverlays(input, voiceAt, seg.durationMs)] }] });
  }

  const mouth: Array<[number, number]> = [[0, 0]];
  const gestures: Array<{ atMs: number; name: Gesture }> = [];
  for (const beat of [...input.beats].sort((a, b) => a.index - b.index)) {
    const at = voiceAt.get(`nar-${String(beat.index).padStart(4, "0")}`);
    if (at === undefined) continue; // cut
    for (const [ms, level] of beat.mouth ?? []) {
      const last = mouth.at(-1)!;
      if (last[0] === at + ms) mouth.pop();
      if (mouth.at(-1)?.[1] !== level) mouth.push([at + ms, level]);
    }
    const cue = cueOf(beat.words);
    if (beat.gesture !== undefined) gestures.push({ atMs: at + (cue?.startMs ?? 0), name: beat.gesture });
  }

  return TimelineV2.parse({
    ...film,
    segments: [{ ...seg, overlays: [...seg.overlays, {
      id: "character", kind: "character", characterId: input.character,
      startMs: 0, durationMs: seg.durationMs, z: 10, frame: NARRATOR_FRAME,
      gestures, mouth: mouth.filter(([ms]) => ms < seg.durationMs),
    }] }],
  });
}
