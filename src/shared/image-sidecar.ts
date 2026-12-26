import { access, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Availability } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import { PHOTO, textIn, verifyNoText } from "@shared/no-text.ts";
import { ocrWords } from "@shared/ocr.ts";

/**
 * What the MLX image providers share: `sidecars/mlx_image.py`, one spawn a batch (ADR 0002),
 * each image read back and one that reads words drawn once more. A provider keeps what is
 * its model's own: sizes, steps, prompt rules.
 */
/** Read per call, so a test can point it at a fake sidecar whatever imported this first. */
const python = (): string => process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/mlx_image.py");

export interface StillJob {
  readonly unitId: string; readonly prompt: string; readonly seed: number; readonly steps: number;
  readonly width: number; readonly height: number; readonly outPath: string;
  readonly referencePath?: string | undefined;
  /** How much of the reference is kept: mflux skips that share of the steps. */
  readonly imageStrength?: number;
}

export async function sidecarReady(): Promise<Availability> {
  try {
    await access(python());
    await access(SCRIPT);
    return { ok: true };
  } catch {
    return { ok: false, reason: "sidecar venv missing — run `bun run sidecar:install`" };
  }
}

/** The reference stills in a folder, by name; none for "". */
export async function referencesIn(dir: string, note: (message: string) => void): Promise<string[]> {
  if (dir === "") return [];
  const found = (await readdir(resolve(dir)).catch(() => []))
    .filter((f) => /\.(png|jpe?g|webp|avif)$/iu.test(f)).sort().map((f) => join(resolve(dir), f));
  if (found.length === 0) note(`no reference images in ${dir}; falling back to text-to-image`);
  return found;
}

export async function* drawStills(id: string, jobs: ReadonlyArray<StillJob>, env: Readonly<Record<string, string>>, ctx: {
  readonly signal: AbortSignal; report(unitId: string, message: string): void;
}) {
  const generate = async function* (batch: ReadonlyArray<StillJob>) {
    const events = streamJsonl(python(), ["-I", SCRIPT], batch, { env, signal: ctx.signal, onLog: (line) => ctx.report("image", line) });
    for await (const event of events) {
      if (event.type === "fatal") throw new Error(`${id} failed to load: ${event.error}`);
      if (event.type !== "result") continue;
      if (!event.ok) {
        yield { unitId: event.unitId, ok: false as const, error: event.error };
        continue;
      }
      const out = outOfResult(event);
      yield { unitId: event.unitId, ok: true as const, paths: [out.imagePath], out };
    }
  };
  yield* verifyNoText(jobs, generate, async (path) => textIn(await ocrWords(path, undefined, PHOTO)), ctx.report);
}

/**
 * What a sidecar's `result` event becomes on the artifact's row.
 *
 * A measurement is a column. `peakMemoryGB` is the only honest figure for what a
 * generation cost on this machine — `ps` RSS lies about MLX, which allocates through
 * Metal's unified memory, so a working FLUX shows ~100 MB and a dead one shows the same.
 */
export function outOfResult(event: Record<string, unknown>): { imagePath: string; width: number; height: number; peakMemoryGB?: number } {
  const peak = event["peakMemoryGB"];
  return {
    imagePath: String(event["imagePath"]),
    width: Number(event["width"]),
    height: Number(event["height"]),
    // Optional, never zero: "this run did not measure it" and "it used no memory"
    // are different claims and only one of them is ever true.
    ...(typeof peak === "number" && Number.isFinite(peak) && peak > 0 ? { peakMemoryGB: peak } : {}),
  };
}
