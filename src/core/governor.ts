import { totalmem } from "node:os";
import type { ProviderMeta } from "@core/provider.ts";

/**
 * The memory constraint, encoded (sized from the machine). One heavy model resident at a time — that is the single
 * binding limit the whole repo is shaped around (AGENTS.md), and this is the only place
 * that enforces it rather than assuming it.
 *
 * Phase 0 scope per 06-build-order: a plain async mutex. No thermal pacing, no eviction,
 * no fallback chains. Those are Phase 1 and belong here when they land.
 */
export interface GovernorOptions {
  /** Unified memory on the machine. Default: what this machine has (was a fixed 16). */
  readonly totalGB?: number;
  /** Held back for macOS, Bun, ffmpeg and Chromium headroom (docs/01-architecture.md). */
  readonly reserveGB?: number;
}

export interface LeaseHooks {
  load?(): Promise<void>;
  unload?(): Promise<void>;
  /** The model left in memory after the body, by name; see `settle`. */
  readonly holds?: string;
}

export class Governor {
  readonly #totalGB: number;
  readonly #reserveGB: number;
  readonly #resident = new Map<string, number>();
  /** Promise chain: the tail is whatever the last heavy lease is waiting on. */
  #heavyQueue: Promise<unknown> = Promise.resolve();
  /** A model whose lease ended and whose unload is owed. The next lease may want it: the brain takes 19 s to load. */
  #held: { readonly model: string; readonly unload: () => Promise<void> } | undefined;

  constructor(opts: GovernorOptions = {}) {
    // The machine's own memory: a fixed 16 capped a 32 GB Mac's models at 11 GB.
    this.#totalGB = opts.totalGB ?? Math.round(totalmem() / 1024 ** 3);
    this.#reserveGB = opts.reserveGB ?? 5;
  }

  /** Provider ids currently holding a lease. Exists so a failure can say what was loaded. */
  resident(): string[] {
    return [...this.#resident.keys()];
  }

  get budgetGB(): number {
    return this.#totalGB - this.#reserveGB;
  }

  /**
   * Run `body` while holding a lease. Heavy providers are serialised against each other;
   * light ones run freely. `load` runs before the body and `unload` always runs after,
   * including when the body throws — a model that outlives its lease is the failure this
   * class exists to prevent. A lease that `holds` a model leaves it for the next lease of the
   * same one; any other lease, and `settle`, unloads it first.
   */
  async lease<T>(meta: ProviderMeta, body: () => Promise<T>, hooks: LeaseHooks = {}): Promise<T> {
    if (meta.ramGB > this.budgetGB) {
      throw new Error(
        `${meta.id} needs ${meta.ramGB} GB and does not fit the budget of ` +
          `${this.budgetGB} GB (${this.#totalGB} GB total, ${this.#reserveGB} GB reserved). ` +
          "Use a smaller quantization or a lighter model.",
      );
    }

    if (!meta.heavy) return this.#run(meta, body, hooks);

    // Queue behind every earlier heavy lease. Chaining on the settled result rather than
    // the value means one failure does not poison the queue for everything after it.
    const turn = this.#heavyQueue.then(
      () => this.#run(meta, body, hooks),
      () => this.#run(meta, body, hooks),
    );
    this.#heavyQueue = turn.catch(() => undefined);
    return turn;
  }

  async #run<T>(meta: ProviderMeta, body: () => Promise<T>, hooks: LeaseHooks): Promise<T> {
    if (this.#held?.model !== hooks.holds) await this.settle();
    this.#held = undefined;
    this.#resident.set(meta.id, meta.ramGB);
    try {
      await hooks.load?.();
      return await body();
    } finally {
      this.#resident.delete(meta.id);
      const unload = async (): Promise<void> => {
        // Unload must not mask the body's error: a failure here is reported, not thrown.
        try {
          await hooks.unload?.();
        } catch (err) {
          process.stderr.write(`governor: ${meta.id} unload failed: ${String(err)}\n`);
        }
      };
      if (hooks.holds === undefined) await unload();
      else this.#held = { model: hooks.holds, unload };
    }
  }

  /** Unload what the last lease left in memory. The end of a run calls it. */
  async settle(): Promise<void> {
    const held = this.#held;
    this.#held = undefined;
    await held?.unload();
  }
}
