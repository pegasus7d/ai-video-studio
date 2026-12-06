import { describe, expect, test } from "bun:test";
import { CommandError, runCommand, runOrThrow } from "@core/sidecar.ts";

describe("runCommand", () => {
  test("captures stdout and a zero exit", async () => {
    const r = await runCommand("echo", ["hello"]);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe("hello");
  });

  test("captures stderr and a non-zero exit without throwing", async () => {
    const r = await runCommand("sh", ["-c", "echo oops >&2; exit 3"]);
    expect(r.code).toBe(3);
    expect(r.stderr.trim()).toBe("oops");
  });

  test("feeds stdin", async () => {
    const r = await runCommand("cat", [], { stdin: "piped input" });
    expect(r.stdout).toBe("piped input");
  });

  test("a timeout stops the process rather than hanging the render", async () => {
    const r = await runCommand("sleep", ["10"], { timeoutMs: 150 });
    expect(r.code).not.toBe(0);
  });

  test("an external abort signal stops it too", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    const r = await runCommand("sleep", ["10"], { signal: ac.signal });
    expect(r.code).not.toBe(0);
  });
});

describe("runOrThrow", () => {
  test("returns normally on success", async () => {
    expect((await runOrThrow("echo", ["ok"])).stdout.trim()).toBe("ok");
  });

  test("throws a CommandError carrying stderr, so a failed render says why", async () => {
    const err = await runOrThrow("sh", ["-c", "echo boom >&2; exit 1"]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CommandError);
    expect((err as CommandError).message).toContain("boom");
    expect((err as CommandError).result.code).toBe(1);
  });
});
