/**
 * The particle bake (plan 07 §4.7, ADR 0025): "reach out and the stars scatter".
 *
 * Scattering is stateful — where a particle is at frame n depends on every frame
 * before it — and a page whose frame n depends on the frames before it breaks the
 * render contract. So the simulation runs here, once, before the page exists: a fixed
 * step of 1/fps from a seed, a pure function of the followed point and the params.
 * The block only draws frame n of what this returns. Ours; no particle library showed
 * a fixed-step, seedable API (plan 07 §9).
 *
 * Coordinates are fractions of the frame as seen, like the tracks they react to.
 * ponytail: plain Euler and an O(n) loop a step; 400 particles x 30 s is ~360k updates.
 */
export type PathPoint = readonly [number, number] | undefined;
/** Every followed point on one frame (each hand in view); empty when none was measured. */
export type Hands = ReadonlyArray<readonly [number, number]>;
const handsOf = (h: PathPoint | Hands): Hands => (h === undefined ? [] : typeof h[0] === "number" ? [h as readonly [number, number]] : (h as Hands));

export interface ParticleParams {
  readonly count: number;
  /** Reach radius around the followed point, as a fraction of the frame. */
  readonly radius: number;
  /** Share of particles drawn in front of the person; the rest go behind (the matte sandwich). */
  readonly front: number;
  readonly seed: number;
}

export interface Baked {
  readonly fps: number;
  /** Per particle: 0 behind the person, 1 in front. Fixed at seed. */
  readonly layer: number[];
  /** Per frame, `[x0, y0, x1, y1, …]`, rounded to 1e-4 of the frame. */
  readonly xy: number[][];
  /** The first frame a particle was pushed — when the effect fired — if it ever was. */
  readonly firstPush?: number;
}

/** The block variables the bake reads, so `blocks:check` counts them as read. */
export const PARTICLE_READS = ["count", "radius", "front", "seed"] as const;

/** mulberry32: small, seedable, the same numbers on every machine. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Idle sway around home, so a field with no hand still lives. */
const SWAY = 0.012;
/** Spring back to home, per second squared, and the share of velocity kept a step. */
const SPRING = 3;
const DAMP = 0.9;
/** A particle inside the radius leaves it in at most this many frames. */
const EXIT_FRAMES = 4;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export function bakeParticles(path: ReadonlyArray<PathPoint | Hands>, p: ParticleParams, fps: number): Baked {
  const rand = rng(p.seed);
  const n = Math.round(p.count);
  const dt = 1 / fps;
  const home = Array.from({ length: n }, () => [0.04 + 0.92 * rand(), 0.04 + 0.92 * rand()] as const);
  const layer = home.map(() => (rand() < p.front ? 1 : 0));
  const phase = home.map(() => 2 * Math.PI * rand());
  const pos = home.map(([x, y]) => [x, y]);
  const vel = home.map(() => [0, 0]);
  const exitSpeed = (p.radius * fps) / EXIT_FRAMES;
  const xy: number[][] = [];
  let firstPush: number | undefined;

  for (let f = 0; f < path.length; f++) {
    // Frame f is drawn as it stands; the step after it moves to f + 1.
    xy.push(pos.flatMap(([x, y]) => [r4(x!), r4(y!)]));
    const hands = handsOf(path[f]);
    const t = f * dt;
    for (let i = 0; i < n; i++) {
      const q = pos[i]!, v = vel[i]!, h = home[i]!, ph = phase[i]!;
      const tx = h[0] + SWAY * Math.sin(0.7 * t + ph), ty = h[1] + SWAY * Math.cos(0.5 * t + ph);
      v[0] = (v[0]! + SPRING * (tx - q[0]!) * dt) * DAMP;
      v[1] = (v[1]! + SPRING * (ty - q[1]!) * dt) * DAMP;
      for (const hand of hands) {
        const dx = q[0]! - hand[0], dy = q[1]! - hand[1];
        const d = Math.hypot(dx, dy);
        if (d < p.radius) {
          // Dead centre has no "away": the particle's own phase picks a direction.
          const [ux, uy] = d > 1e-9 ? [dx / d, dy / d] : [Math.cos(ph), Math.sin(ph)];
          const out: number = v[0]! * ux + v[1]! * uy;
          if (out < exitSpeed) { v[0] = v[0]! + (exitSpeed - out) * ux; v[1] = v[1]! + (exitSpeed - out) * uy; }
          firstPush ??= f;
        }
      }
      q[0] = q[0]! + v[0]! * dt;
      q[1] = q[1]! + v[1]! * dt;
    }
  }
  return { fps, layer, xy, ...(firstPush === undefined ? {} : { firstPush }) };
}
