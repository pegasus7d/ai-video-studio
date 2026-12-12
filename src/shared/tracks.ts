import { z } from "zod";

/**
 * The measurements of footage (plan 07 §4.7, ADR 0025), as files and as artifact `out`s.
 * Here and not in the stages because a tool reads them (`read_tracks`), and tools may
 * not import a stage. Coordinates are fractions of the frame as seen (after rotation),
 * so a track measured at 720p places correctly on a 4K render.
 */
const Point = z.tuple([z.number(), z.number()]);

/** One sampled frame. `unresolved` means no hand was found — never a guessed point. */
export const TrackFrame = z.strictObject({
  tMs: z.number().int().nonnegative(),
  status: z.enum(["measured", "unresolved"]),
  reason: z.string().optional(),
  hands: z.array(z.strictObject({
    /** The person's own side: from the nearer pose wrist, else the model's label. */
    side: z.enum(["L", "R"]),
    sideFrom: z.enum(["pose", "model"]),
    score: z.number(),
    /** MediaPipe's 21 hand points: 0 wrist, 4 thumb tip, 8 index tip … 20 little tip. */
    points: z.array(Point).length(21),
  })),
  /** 33 body points `[x, y, visibility]`, whenever a body was found. */
  pose: z.array(z.tuple([z.number(), z.number(), z.number()])).length(33).optional(),
  /** `[x, y, w, h]`, from the pose's face points. */
  face: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
}).refine((f) => (f.status === "measured" ? f.hands.length > 0 : f.hands.length === 0 && f.reason !== undefined), {
  message: "a measured frame has a hand; an unresolved one has none, and says why",
});
export type TrackFrame = z.infer<typeof TrackFrame>;

/** The file a `landmarks` artifact points at. */
export const LandmarkTracks = z.strictObject({
  fps: z.number().positive(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  frames: z.array(TrackFrame),
});
export type LandmarkTracks = z.infer<typeof LandmarkTracks>;

/** What every analysis artifact says about itself (plan 07 §5, S12 row). */
const Measured = {
  /** Sample rate of the analysis, which is not the clip's. */
  fps: z.number().positive(),
  frames: z.number().int().nonnegative(),
  /** Frames with something found; `frames - measured` are `unresolved`. */
  measured: z.number().int().nonnegative(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  loadMs: z.number().int().nonnegative(),
  peakMemoryGB: z.number().nonnegative(),
};

export const LandmarksOut = z.strictObject({ tracksPath: z.string().min(1), ...Measured });

/** An 8-bit grey FFV1 video, one frame per sample; `coverage` is its per-frame share. */
export const MatteOut = z.strictObject({
  maskPath: z.string().min(1), coverage: z.array(z.number().min(0).max(1)), ...Measured,
});

/**
 * The camera's path (plan 07 §4.7, S14): per sampled frame, the planar homography that
 * carries a point of the anchor frame to where that scene point is on this frame, in
 * fractions of the frame. Not a 3D solve: where matches do not fit one plane (parallax,
 * a cut) the frame is `unresolved` with the reason — never a guessed matrix. A new
 * `anchorMs` starts after a lost stretch; transforms relate only frames of one anchor.
 */
const M3 = z.array(z.array(z.number()).length(3)).length(3);
export const CameraFrame = z.strictObject({
  tMs: z.number().int().nonnegative(),
  status: z.enum(["measured", "unresolved"]),
  reason: z.string().optional(),
  anchorMs: z.number().int().nonnegative().optional(),
  anchorToFrame: M3.optional(),
  inliers: z.number().int().nonnegative().optional(),
  inlierRatio: z.number().optional(),
  medianResidualPx: z.number().optional(),
}).refine((f) => (f.status === "measured" ? f.anchorToFrame !== undefined && f.anchorMs !== undefined : f.anchorToFrame === undefined && f.reason !== undefined), {
  message: "a measured frame has its transform and anchor; an unresolved one has none, and says why",
});
export type CameraFrame = z.infer<typeof CameraFrame>;
export const CameraPath = z.strictObject({
  fps: z.number().positive(), width: z.number().int().nonnegative(), height: z.number().int().nonnegative(),
  frames: z.array(CameraFrame),
});
export type CameraPath = z.infer<typeof CameraPath>;
export const CameraOut = z.strictObject({ cameraPath: z.string().min(1), ...Measured });

/**
 * Relative depth (plan 07 S14, off by default): a 16-bit grey FFV1 video, one frame per
 * sample, nearer brighter, each frame stretched to its own range — so it orders points
 * within a frame and says nothing absolute or across frames.
 */
export const DepthOut = z.strictObject({
  depthPath: z.string().min(1), ...Measured,
  /** A still only (motion B): its near layer (RGBA) and inpainted far layer, and the ms it took. */
  layers: z.strictObject({ foreground: z.string().min(1), background: z.string().min(1) }).optional(),
  ms: z.number().int().nonnegative().optional(),
});

/** Cut list. `resumes` names an earlier shot the camera came back to, when one did. */
export const ShotsOut = z.strictObject({
  shots: z.array(z.strictObject({
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    resumes: z.number().int().nonnegative().optional(),
  })).min(1),
});

/** What every analysis unit is given (`stages/ingest/clips.ts`). */
export const ClipIn = z.strictObject({ clipPath: z.string().min(1), durationMs: z.number().int().positive() });

/** Abutting shots from cut times; cuts at the very ends or out of order are dropped. */
export function shotsFromCuts(cuts: ReadonlyArray<number>, durationMs: number): z.infer<typeof ShotsOut>["shots"] {
  const inner = [...new Set(cuts)].filter((c) => c > 0 && c < durationMs).sort((a, b) => a - b);
  const edges = [0, ...inner, durationMs];
  return edges.slice(1).map((endMs, i) => ({ startMs: edges[i]!, endMs }));
}
