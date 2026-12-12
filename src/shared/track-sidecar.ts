import { access, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Availability, UnitResult, WorkUnit } from "@core/provider.ts";
import type { RunContext } from "@core/run-context.ts";
import { runCommand, streamJsonl } from "@core/sidecar.ts";

/**
 * The one way a footage-analysis provider talks to its Python sidecar (ADR 0002):
 * one spawn per batch, a file per clip in the artifact store, `loadMs` from the
 * sidecar's `ready` line onto every unit's `out` (plan 07 §5: load time and peak
 * memory are findable per analysis). The provider supplies what is its own: the
 * script, its env, the job's extra fields and how a result becomes its `out`.
 */
export const PYTHON = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");

/** Available when the venv has every module the sidecar needs, not merely exists. */
export async function canImport(modules: ReadonlyArray<string>): Promise<Availability> {
  const missing = "sidecar venv lacks " + modules.join(", ") + " — run `bun run sidecar:install`";
  try {
    await access(PYTHON);
  } catch {
    return { ok: false, reason: missing };
  }
  // find_spec, not import: importing torch takes seconds, and this runs on every plan.
  const r = await runCommand(PYTHON, ["-I", "-c",
    `import importlib.util as u, sys; sys.exit(any(u.find_spec(m) is None for m in ${JSON.stringify(modules)}))`], { timeoutMs: 60_000 });
  return r.code === 0 ? { ok: true } : { ok: false, reason: missing };
}

export interface TrackJob {
  readonly script: string;
  readonly stage: string;
  readonly ext: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly job: Readonly<Record<string, unknown>>;
}

export async function* runTrackSidecar<T>(
  spec: TrackJob,
  units: ReadonlyArray<WorkUnit<{ clipPath: string }>>,
  ctx: RunContext,
  toOut: (result: Readonly<Record<string, unknown>>, outPath: string, loadMs: number) => T,
): AsyncGenerator<UnitResult<T>> {
  if (units.length === 0) return;
  const outPaths = new Map(units.map((u) => [u.unitId, ctx.artifactPath(spec.stage, u.unitId, u.inputHash, spec.ext)]));
  await Promise.all([...outPaths.values()].map((p) => mkdir(dirname(p), { recursive: true })));
  const jobs = units.map((u) => ({ ...spec.job, unitId: u.unitId, clipPath: u.input.clipPath, outPath: outPaths.get(u.unitId) }));

  let loadMs = 0;
  const events = streamJsonl(PYTHON, ["-I", resolve(spec.script)], jobs, {
    ...(spec.env === undefined ? {} : { env: spec.env }),
    signal: ctx.signal,
    onLog: (line) => ctx.report(spec.stage, line),
  });
  for await (const event of events) {
    if (event.type === "ready") loadMs = event.loadMs;
    if (event.type === "fatal") throw new Error(`${spec.script} failed to load: ${event.error}`);
    if (event.type !== "result") continue;
    if (!event.ok) {
      yield { unitId: event.unitId, ok: false, error: event.error };
      continue;
    }
    const outPath = outPaths.get(event.unitId) ?? "";
    try {
      yield { unitId: event.unitId, ok: true, paths: [outPath], out: toOut(event, outPath, loadMs) };
    } catch (err) {
      yield { unitId: event.unitId, ok: false, error: String(err) };
    }
  }
}
