import { expect, test } from "bun:test";
import pkg from "../../package.json";

/**
 * Bun 1.2.17 SIGKILLs this suite late, near the ffmpeg-spawning tests: EXC_GUARD,
 * a close() on a file descriptor it had already closed and the OS had since
 * handed to a guarded system descriptor. 1.4.5 runs it green. Bun does not
 * enforce `engines`, and `bun run check` runs whichever `bun` is first on PATH
 * (Homebrew's and nvm's can differ), so the range is checked here, by the
 * runtime actually running the tests: a red line naming the cause beats a kill.
 */
test(`the Bun running the tests satisfies engines.bun (${pkg.engines.bun})`, () => {
  expect(Bun.semver.satisfies(Bun.version, pkg.engines.bun)).toBe(true);
});
