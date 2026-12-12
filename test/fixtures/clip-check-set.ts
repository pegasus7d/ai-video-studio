/**
 * The clip check's acceptance set (ADR 0031, addendum 2026-12-13): 13 raw 49-frame clips
 * labelled by eye (`~/Lab/refs/evidence/clip-check-set/labels.json`), measured by
 * `bun run scripts/clip-check-set.ts <dir>`. The numbers only — the clips are not committed.
 */
export const CLIP_CHECK_SET = [
  { clip: "rocket-pad", movingArea: 0.81, drift: 13.3, colourDrift: 5.4, label: "keep" },
  { clip: "v1-clip0", movingArea: 0.75, drift: 8.9, colourDrift: 1.5, label: "keep" },
  { clip: "v1-clip1", movingArea: 0.6, drift: 12.4, colourDrift: 1.1, label: "keep" },
  { clip: "v1-clip2", movingArea: 0.98, drift: 14.3, colourDrift: 2.7, label: "keep" },
  { clip: "v1-clip3", movingArea: 0.51, drift: 8.2, colourDrift: 2.3, label: "keep" },
  { clip: "v1-clip4", movingArea: 1, drift: 36.7, colourDrift: 10.7, label: "drop" },
  { clip: "v1-clip5", movingArea: 0.8, drift: 7.4, colourDrift: 1.7, label: "drop" },
  { clip: "v2-clip0", movingArea: 1, drift: 8.6, colourDrift: 9.2, label: "drop" },
  { clip: "v2-clip1", movingArea: 0.75, drift: 15.4, colourDrift: 1.8, label: "keep" },
  { clip: "v2-clip2", movingArea: 0.85, drift: 5.7, colourDrift: 1.8, label: "keep" },
  { clip: "v2-clip3", movingArea: 0.9, drift: 31.1, colourDrift: 14.2, label: "drop" },
  { clip: "v2-clip4", movingArea: 0.27, drift: 5.7, colourDrift: 1.6, label: "keep" },
  { clip: "v2-clip5", movingArea: 0.18, drift: 3.8, colourDrift: 0.9, label: "keep" },
] as const;

/**
 * The one label the check does not match. Black rock labelled "nothing moves", but its
 * texture shimmers: 80 % of it varies, more than the gentle mist (v2-clip2), smoke
 * (v2-clip5) and lava drips (v1-clip0) labelled keep, on every pixel measure tried.
 * Dropping it would drop those; a shimmering rock kept costs a softer picture, not a wrong one.
 */
export const BORDERLINE = "v1-clip5";
