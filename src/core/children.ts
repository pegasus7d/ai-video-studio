/**
 * Every sidecar this process has spawned and not yet reaped, and taking them down
 * with us when we go.
 *
 * `pkill` on an avs run left four FLUX processes alive, one of them for minutes, each
 * holding GPU memory for work nobody was waiting for: the parent took SIGTERM and died
 * without touching its children, because nothing was tracking them. ADR 0002 makes
 * `sidecar.ts` the only place allowed to spawn; this is the only place that reaps.
 */
type Killable = { kill(signal?: number | NodeJS.Signals): void };

const children = new Set<Killable>();
let handlersInstalled = false;

export function track(child: Killable): void {
  children.add(child);
}

export function untrack(child: Killable): void {
  children.delete(child);
}

/** How many sidecars are alive right now. Exists so a test can prove the tracking. */
export function liveChildren(): number {
  return children.size;
}

/** Kill every sidecar this process started. Idempotent, and safe with none. */
export function killChildren(): void {
  for (const child of children) {
    try {
      child.kill();
    } catch {
      /* already gone: throwing here would skip the rest */
    }
  }
}

/**
 * SIGKILL cannot be caught, so `kill -9` still orphans them — but SIGTERM is what
 * `pkill` and a terminal's own shutdown send, and that is the case that actually
 * happened. Installed on first spawn rather than at import, so merely importing this
 * module from a test does not change the process's signal behaviour.
 */
export function installHandlers(): void {
  if (handlersInstalled) return;
  handlersInstalled = true;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      killChildren();
      process.exit(130);
    });
  }
  process.on("exit", killChildren);
}
