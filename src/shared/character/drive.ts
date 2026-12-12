/**
 * The presenter's motion, one value a frame (ADR 0026): what the LivePortrait sidecar
 * adds to the portrait's own keypoints. A pure function of the mouth track, the clip's
 * length and a seed, so a re-render draws the same face.
 *
 * - `lip`: LivePortrait's "lip close <-> open" control (its Gradio slider runs -90..120),
 *   eased toward `level / 3 * lipOpen` so the jaw moves over a frame or two, not in steps.
 * - `blink`: its eyelid control, a short open-shut-open every two to five seconds.
 * - `pitch` / `yaw` / `roll`: degrees added to the portrait's head pose, a slow sway that
 *   fades in and out over half a second so the clip starts and ends on the still.
 */
export interface DriveInput {
  readonly mouth: ReadonlyArray<readonly [number, number]>;
  readonly fps: number;
  readonly durationMs: number;
  readonly seed: number;
  /** The lip value at mouth level 3. ponytail: one linear map; the calibration knob for a face that reads shut or gaping. */
  readonly lipOpen: number;
  /** The eyelid value of a full blink. */
  readonly blink: number;
  /** The largest head turn, in degrees. */
  readonly swayDeg: number;
}

export interface Drive {
  readonly lip: number[]; readonly blink: number[];
  readonly pitch: number[]; readonly yaw: number[]; readonly roll: number[];
}

const EASE = 0.6;
const FADE_MS = 500;
const EDGE_FRAMES = 5;
const r2 = (v: number): number => Math.round(v * 100) / 100 + 0; // + 0: never -0

/** mulberry32: a seeded generator, so the blinks and the sway belong to the seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function driveFrames(i: DriveInput): Drive {
  const n = Math.max(1, Math.ceil((i.durationMs * i.fps) / 1000));
  const at = (k: number): number => (k * 1000) / i.fps;
  const rand = rng(i.seed);

  const lip: number[] = [];
  let key = 0;
  let open = 0;
  for (let k = 0; k < n; k++) {
    while (key + 1 < i.mouth.length && i.mouth[key + 1]![0] <= at(k)) key++;
    const level = (i.mouth[key]?.[0] ?? Infinity) <= at(k) ? i.mouth[key]![1] : 0;
    open += EASE * ((level / 3) * i.lipOpen - open);
    lip.push(r2(open));
  }

  const blink = new Array<number>(n).fill(0);
  const len = Math.max(3, Math.round(0.16 * i.fps));
  for (let ms = 600 + rand() * 2500; ; ms += 2000 + rand() * 3000) {
    const start = Math.round((ms * i.fps) / 1000);
    if (start + len > n - EDGE_FRAMES) break;
    for (let j = 0; j < len; j++) blink[start + j] = j === 0 || j === len - 1 ? i.blink / 2 : i.blink;
  }

  const fade = (t: number): number => {
    const x = Math.max(0, Math.min(1, t / FADE_MS, (i.durationMs - t) / FADE_MS));
    return x * x * (3 - 2 * x);
  };
  const wave = (amp: number, baseMs: number) => {
    const period = baseMs * (0.85 + 0.3 * rand());
    return Array.from({ length: n }, (_, k) => r2(amp * i.swayDeg * Math.sin((2 * Math.PI * at(k)) / period) * fade(at(k))));
  };
  return { lip, blink, yaw: wave(1, 5200), pitch: wave(0.5, 3700), roll: wave(0.4, 6900) };
}
