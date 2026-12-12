import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { streamJsonl, type SidecarEvent } from "@core/sidecar.ts";

const PY = resolve("sidecars/.venv/bin/python");
const STUB = resolve("test/core/fixtures/echo_sidecar.py");

async function drain(
  jobs: ReadonlyArray<unknown>,
  env: Record<string, string> = {},
  onLog?: (l: string) => void,
): Promise<SidecarEvent[]> {
  const out: SidecarEvent[] = [];
  for await (const e of streamJsonl(PY, ["-I", STUB], jobs, { env, ...(onLog ? { onLog } : {}) })) {
    out.push(e);
  }
  return out;
}

describe("streamJsonl", () => {
  test("loads once for the whole batch, then yields one result per job", async () => {
    const events = await drain([
      { unitId: "a", text: "one", n: 1 },
      { unitId: "b", text: "two", n: 2 },
      { unitId: "c", text: "three", n: 3 },
    ]);
    expect(events.filter((e) => e.type === "ready")).toHaveLength(1);
    const results = events.filter((e) => e.type === "result");
    expect(results.map((r) => r.unitId)).toEqual(["a", "b", "c"]);
  });

  test("carries the sidecar's own fields through on a result", async () => {
    const [, first] = await drain([{ unitId: "a", text: "hello", n: 7 }]);
    expect(first?.type).toBe("result");
    if (first?.type !== "result" || !first.ok) throw new Error("expected an ok result");
    expect(first["echo"]).toBe("hello");
    expect(first["n"]).toBe(7);
    expect(first.durationMs).toBeGreaterThanOrEqual(0);
  });

  test("one failing unit does not kill the batch — the rest still stream", async () => {
    const events = await drain([
      { unitId: "a", text: "ok" },
      { unitId: "b", boom: true },
      { unitId: "c", text: "also ok" },
    ]);
    const results = events.filter((e) => e.type === "result");
    expect(results.map((r) => r.unitId)).toEqual(["a", "b", "c"]);
    expect(results.map((r) => r.ok)).toEqual([true, false, true]);
  });

  test("reports a load failure as fatal rather than hanging", async () => {
    const events = await drain([{ unitId: "a" }], { ECHO_FAIL_LOAD: "1" });
    const fatal = events.find((e) => e.type === "fatal");
    expect(fatal?.type).toBe("fatal");
    if (fatal?.type === "fatal") expect(fatal.error).toContain("weights not found");
  });

  test("stderr chatter reaches onLog and never corrupts the protocol", async () => {
    const logs: string[] = [];
    const events = await drain(
      [{ unitId: "a", text: "x" }, { unitId: "b", text: "y" }],
      { ECHO_NOISY: "1" },
      (l) => logs.push(l),
    );
    expect(events.filter((e) => e.type === "result")).toHaveLength(2);
    expect(logs.some((l) => l.includes("progress bar"))).toBe(true);
  });

  test("an empty batch still loads and exits cleanly", async () => {
    expect((await drain([])).map((e) => e.type)).toEqual(["ready"]);
  });

  // 06 S3, the part S12 needs: an analysis sidecar talks for minutes, and its chatter
  // has to be readable while it does, not after.
  test("stderr lines arrive before the first result, not after the last", async () => {
    const seen: string[] = [];
    for await (const e of streamJsonl(PY, ["-I", STUB], [{ unitId: "a", sleepMs: 400 }], {
      onLog: (l) => seen.push(`log:${l}`),
    })) seen.push(e.type);
    expect(seen.indexOf("log:working on it")).toBeGreaterThan(-1);
    expect(seen.indexOf("log:working on it")).toBeLessThan(seen.indexOf("result"));
  });

  test("an unexplained exit's error contains the last stderr lines", async () => {
    const err = await drain([{ unitId: "a", die: true }]).catch((e: unknown) => e);
    expect(String(err)).toContain("exited 3");
    expect(String(err)).toContain("line 59");
    expect(String(err)).not.toContain("line 0\n");
  });
});
