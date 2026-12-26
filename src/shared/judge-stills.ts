import { hashJson } from "@core/hash.ts";
import type { UnitResult, WorkUnit } from "@core/provider.ts";
import { type PictureVerdict, reworded, sayProblems } from "@shared/picture-check.ts";

export type Judged = PictureVerdict;
type Prompted = { readonly prompt: string; readonly plate?: boolean | undefined };
type Still = { readonly imagePath: string };

export interface JudgeStillsOptions<I extends Prompted, O extends Still> {
  readonly generate: (units: ReadonlyArray<WorkUnit<I>>) => AsyncIterable<UnitResult<O>>;
  readonly judge: (unitId: string, q: { path: string; prompt: string; plate?: true; reference?: string; previous?: string }) => Promise<Judged>;
  /** Lets the judge's model go before the image model loads again (ADR 0006). */
  readonly release: () => Promise<void>;
  readonly note: (unitId: string, message: string) => void;
  readonly retries: number;
  /** Stills drawn before the judge loads: what a kill can cost, against two model loads each. */
  readonly batch: number;
}

/**
 * Draw, look, draw again (ADR 0036): a still with a problem gets a new seed, then a
 * reworded prompt; the try with the fewest problems is kept, with a warning if it has any.
 *
 * Draws and looks alternate as BATCHES, never per picture: one model is resident at a
 * time (ADR 0004). Each retry has its own inputHash, so it cannot overwrite the still it
 * may lose to. A judge that fails costs the verdict, never the still.
 */
export async function* judgeStills<I extends Prompted, O extends Still>(
  units: ReadonlyArray<WorkUnit<I>>, o: JudgeStillsOptions<I, O>,
): AsyncIterable<UnitResult<O & { judged?: Judged & { attempts: number } }>> {
  type Ok = Extract<UnitResult<O>, { ok: true }>;
  const best = new Map<string, { result: Ok; verdict?: Judged }>();
  let reference: string | undefined;

  for (let at = 0; at < units.length; at += o.batch) {
    let todo = units.slice(at, at + o.batch);
    for (let attempt = 1; todo.length > 0; attempt++) {
      const drawn = new Map<string, Ok>();
      for await (const r of o.generate(todo.map((u) => (attempt === 1 ? u : again(u, attempt, best.get(u.unitId)?.verdict))))) {
        if (r.ok) drawn.set(r.unitId, r);
        else if (!best.has(r.unitId)) yield r;
        else o.note(r.unitId, `retry not drawn (${r.error})`);
      }

      const retry: WorkUnit<I>[] = [];
      for (const u of todo) {
        const result = drawn.get(u.unitId);
        const before = best.get(u.unitId);
        if (result !== undefined) {
          const previous = best.get(units[units.indexOf(u) - 1]?.unitId ?? "")?.result.out.imagePath;
          const verdict = await o.judge(u.unitId, {
            path: result.out.imagePath, prompt: u.input.prompt,
            // A plate has no subject to be the same as (ADR 0037).
            ...(u.input.plate === true ? { plate: true as const } : reference === undefined ? {} : { reference }), ...(previous === undefined ? {} : { previous }),
          }).catch((err: unknown) => { o.note(u.unitId, `not judged: ${String(err)}`); return undefined; });
          if (before?.verdict === undefined || (verdict !== undefined && verdict.problems.length < before.verdict.problems.length)) {
            best.set(u.unitId, { result, ...(verdict === undefined ? {} : { verdict }) });
          }
          if (verdict !== undefined && verdict.problems.length > 0 && attempt <= o.retries) {
            o.note(u.unitId, `${sayProblems(verdict)}: drawing it again (${attempt} of ${o.retries})`);
            retry.push(u);
            continue;
          }
        }
        const kept = best.get(u.unitId);
        if (kept === undefined) continue;
        const { result: r, verdict } = kept;
        if (verdict !== undefined && verdict.problems.length > 0) o.note(u.unitId, `warning: kept after ${attempt} tries: ${sayProblems(verdict)}`);
        else if (verdict !== undefined && u.input.plate !== true) reference ??= r.out.imagePath;
        yield { ...r, out: { ...r.out, ...(verdict === undefined ? {} : { judged: { ...verdict, attempts: attempt } }) } };
      }
      await o.release();
      todo = retry;
    }
  }
}

function again<I extends Prompted>(u: WorkUnit<I>, attempt: number, v: Judged | undefined): WorkUnit<I> {
  const input = attempt > 2 && v !== undefined ? { ...u.input, prompt: reworded(u.input.prompt, v, u.input.plate) } : u.input;
  // Far from the neighbours: beat i's seed is the film's seed + i.
  return { ...u, input, seed: u.seed + 1000 * (attempt - 1), inputHash: hashJson({ of: u.inputHash, attempt }) };
}
