import { describe, expect, test } from "bun:test";
import { killChildren, liveChildren } from "@core/children.ts";
import { runCommand } from "@core/sidecar.ts";

/**
 * A killed render must not leave its sidecars behind.
 *
 * `pkill` on an avs run left four FLUX processes alive, one of them for minutes, each
 * holding GPU memory for work nobody was waiting for. The parent took SIGTERM and died
 * without touching its children, because nothing was tracking them.
 */
describe("child tracking", () => {
  test("a finished command leaves nothing behind", async () => {
    await runCommand("true", []);
    expect(liveChildren()).toBe(0);
  });

  test("a failing command is untracked too, not leaked by the error path", async () => {
    await runCommand("false", []).catch(() => undefined);
    expect(liveChildren()).toBe(0);
  });

  test("killChildren is safe when there are none", () => {
    expect(() => killChildren()).not.toThrow();
    expect(liveChildren()).toBe(0);
  });

  test("a long child is tracked while it runs and gone after killChildren", async () => {
    const pending = runCommand("sleep", ["30"]).catch(() => undefined);
    await Bun.sleep(150);
    expect(liveChildren()).toBe(1);

    killChildren();
    await pending;
    expect(liveChildren()).toBe(0);
  });
});
