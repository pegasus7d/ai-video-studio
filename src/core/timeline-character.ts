import { z } from "zod";

/**
 * A drawn character on the canvas (plan 07 §4.3; ADR 0014 holds — rigged, never
 * generated). The element names a rig in `characters/<id>/` and carries three keyed
 * tracks, all in ms from the element's own start: the held pose, the gestures, and
 * the mouth. A model fills `gestures` with names from {@link GESTURES}; code places
 * them and eases between keys. Nothing here is a coordinate or an angle.
 *
 * Its own file rather than a sixth shape in timeline-elements.ts, which is at its
 * line budget and is edited by the block and footage slices too.
 */
export const GESTURES = ["wave", "point", "present", "shrug", "nod", "think", "walk"] as const;
export const Gesture = z.enum(GESTURES);

const ms = z.number().int().nonnegative();
const ascending = (keys: ReadonlyArray<{ atMs: number } | readonly [number, number]>) =>
  keys.every((k, i) => i === 0 || at(k) >= at(keys[i - 1]!));
const at = (k: { atMs: number } | readonly [number, number]): number => ("atMs" in k ? k.atMs : k[0]);

export const characterFields = {
  kind: z.literal("character"),
  /** A directory under `characters/`; checked as a path component, since a model may reach it. */
  characterId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u, "a character id is lowercase letters, digits and dashes"),
  /** The pose held from `atMs` on; a name the rig defines. Absent: its `idle`. */
  poses: z.array(z.strictObject({ atMs: ms, name: z.string().min(1) })).max(64).default([])
    .refine(ascending, "poses are not in time order"),
  gestures: z.array(z.strictObject({ atMs: ms, name: Gesture })).max(256).default([])
    .refine(ascending, "gestures are not in time order"),
  /** Mouth change points `[ms, level]`, level 0 closed to 3 wide (`shared/mouth-track.ts`). */
  mouth: z.array(z.tuple([ms, z.number().int().min(0).max(3)])).max(20_000).default([])
    .refine(ascending, "mouth keys are not in time order"),
};

export type Gesture = z.infer<typeof Gesture>;
