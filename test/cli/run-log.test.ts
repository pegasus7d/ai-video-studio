import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeRunLog } from "@cli/run-log.ts";
import { parseLogLine } from "@api/run-log-parse.ts";

/**
 * The run log is the contract between a render and anything watching it.
 *
 * `avs run` wrote one and `avs redo` did not, so a re-render started from the UI
 * appeared as a run that never began and was marked interrupted after 120 s. Both
 * commands now use this, which is also the only way the two stay in step.
 */
const tempRun = async (): Promise<string> => mkdtemp(join(tmpdir(), "avs-log-"));

describe("makeRunLog", () => {
  test("writes one line per event, readable by the supervisor's own parser", async () => {
    const dir = await tempRun();
    const log = makeRunLog(dir);
    log.event({ kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "p" });
    await log.flush();

    const text = await readFile(join(dir, "run.log"), "utf8");
    const record = parseLogLine(text.trim());
    expect(record?.kind).toBe("event");
  });

  test("the terminal record carries status and outputs", async () => {
    const dir = await tempRun();
    const log = makeRunLog(dir);
    log.end("done", ["/a/b.mp4"]);
    await log.flush();

    const lines = (await readFile(join(dir, "run.log"), "utf8")).trim().split("\n");
    expect(parseLogLine(lines.at(-1)!)).toEqual({
      kind: "end", status: "done", outputs: ["/a/b.mp4"], at: expect.any(Number),
    });
  });

  test("a failed run says so, so a watcher does not wait forever", async () => {
    const dir = await tempRun();
    const log = makeRunLog(dir);
    log.end("failed", []);
    await log.flush();
    const lines = (await readFile(join(dir, "run.log"), "utf8")).trim().split("\n");
    expect(parseLogLine(lines.at(-1)!)).toMatchObject({ kind: "end", status: "failed" });
  });

  test("every line is prefixed with a timestamp, ahead of the JSON", async () => {
    const dir = await tempRun();
    const log = makeRunLog(dir);
    log.event({ kind: "stage:skip", stage: "video", reason: "routed to none" });
    await log.flush();
    const line = (await readFile(join(dir, "run.log"), "utf8")).trim();
    expect(line).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z \{/u);
  });

  test("events keep their order", async () => {
    const dir = await tempRun();
    const log = makeRunLog(dir);
    for (const stage of ["script", "beats", "tts"]) {
      log.event({ kind: "stage:start", stage, units: 1, reused: 0, providerId: "p" });
    }
    await log.flush();
    const stages = (await readFile(join(dir, "run.log"), "utf8"))
      .trim().split("\n")
      .map((l) => parseLogLine(l))
      .map((r) => (r?.kind === "event" ? r.event.stage : undefined));
    expect(stages).toEqual(["script", "beats", "tts"]);
  });
});
