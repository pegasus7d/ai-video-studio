/**
 * How a wide shot is seen through an upright frame (ADR 0057): a 9:16 window that keeps the faces in it, moving when they
 * do, or, when they are too far apart, a wider window over a blurred copy of the shot. Numbers only.
 */
export interface Box { readonly x: number; readonly w: number }
/** What was found in one frame, in source pixels, `x` the middle. A person whose face was found too is both. */
export interface Look { readonly faces: ReadonlyArray<Box>; readonly people: ReadonlyArray<Box> }
export interface Window { readonly width: number; /** Its middle at the shot's start and end. */ readonly x0: number; readonly x1: number; readonly by: "faces" | "focus" | "hand" }

const even = (n: number): number => 2 * Math.round(n / 2);
/** The width that fills an upright frame whole. */
export const uprightWidth = (height: number): number => even((height * 9) / 16);
const MARGIN = 1.2;
/** A face this much smaller than the shot's biggest is somebody in the background. */
const BACKGROUND = 0.35;
/** A face may lose its ears to the frame, not more. */
const ONE_FACE = 0.8;
/** Under this much of the picture a face is taken to stand still: the detector's own wobble. */
const STILL = 0.06;

const clampX = (x: number, width: number, w: number): number => Math.round(Math.max(width / 2, Math.min(w - width / 2, x)));
const median = (n: ReadonlyArray<number>): number => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]!;

/** The people that matter in one frame: every face but the far ones, and anybody seen without a face (from behind). */
function subjects(l: Look, biggest: number): Box[] {
  const faces = l.faces.filter((f) => f.w >= biggest * BACKGROUND);
  const turned = l.people.filter((p) => !l.faces.some((f) => Math.abs(f.x - p.x) < p.w / 2 + f.w / 2));
  return [...faces.map((f) => ({ x: f.x, w: f.w })), ...turned];
}

export function windowFor(looks: ReadonlyArray<Look>, src: { width: number; height: number }, focusX = src.width / 2): Window {
  const upright = uprightWidth(src.height), biggest = Math.max(0, ...looks.flatMap((l) => l.faces.map((f) => f.w)));
  const seen = looks.map((l) => subjects(l, biggest)).filter((s) => s.length > 0);
  // Nobody found: a square of the shot over the blur, so that a bad guess still shows most of it.
  if (seen.length === 0) { const width = Math.min(src.width, even(src.height)), x = clampX(focusX, width, src.width); return { width, x0: x, x1: x, by: "focus" }; }
  // One person all through: the window follows them. More, or some who come and go: it stands still and holds all of them.
  const alone = seen.every((s) => s.length === 1), all = seen.flat();
  const [left, right] = [Math.min(...all.map((k) => k.x - k.w / 2)), Math.max(...all.map((k) => k.x + k.w / 2))];
  const need = alone ? Math.max(...all.map((k) => k.w)) * ONE_FACE : (right - left) * MARGIN;
  // A little too wide is cut, not laid over a blur that would show as a thin line above and below.
  const width = need <= upright * 1.15 ? upright : Math.min(src.width, even(need));
  if (!alone) { const x = clampX((left + right) / 2, width, src.width); return { width, x0: x, x1: x, by: "faces" }; }
  const [first, last] = [all[0]!.x, all.at(-1)!.x], middle = median(all.map((k) => k.x));
  const [x0, x1] = Math.abs(last - first) > STILL * src.width ? [first, last] : [middle, middle];
  return { width, x0: clampX(x0, width, src.width), x1: clampX(x1, width, src.width), by: "faces" };
}

export function windowByHand(f: { x: number; width: number }, src: { width: number; height: number }): Window {
  const width = Math.min(src.width, Math.max(uprightWidth(src.height), even(f.width))), x = clampX(f.x, width, src.width);
  return { width, x0: x, x1: x, by: "hand" };
}

/** The parts of a Short cut at the film's own cuts, on whole frames. A sliver under 4 frames joins the shot beside it. */
export interface Piece { readonly from: number; readonly to: number }
export function piecesOf(parts: ReadonlyArray<{ from: number; to: number }>, cuts: ReadonlyArray<number>, fps: number): Piece[] {
  return parts.flatMap((p) => {
    const [a, b] = [Math.round(p.from * fps), Math.round(p.to * fps)];
    const at = [a, ...cuts.filter((c) => c >= a + 4 && c <= b - 4).sort((x, y) => x - y), b].filter((c, i, all) => i === 0 || i === all.length - 1 || c - all[i - 1]! >= 4);
    return at.slice(1).map((to, i) => ({ from: at[i]!, to }));
  });
}
