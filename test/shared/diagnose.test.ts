import { describe, expect, test } from "bun:test";
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { createDb } from "@core/db/client.ts";
import { applyOps } from "@core/recipe.ts";
import { writeRecipe } from "@core/thread-recipe.ts";
import { runPipeline } from "@pipeline/run.ts";
import { diagnose, diagnosisOf } from "@shared/diagnose.ts";

/** Owner, 2026-12-27: logs are for the chat to read. A failed node is said in one plain line, with the fix when there is one. */
const node = (over: Partial<Parameters<typeof diagnose>[0]> = {}) =>
  ({ node: "script", tools: ["fixture"], offered: ["fixture", "ollama/qwen"], errors: ["script-0000: fixture script.txt unreadable: Error: ENOENT: no such file"], ...over });

describe("diagnose", () => {
  test("a script read from a file that is not there: say so, and offer the tool that writes one", () => {
    const d = diagnose(node());
    expect(d.says).toBe("The script node reads a script from a file, and this film has none.");
    expect(d.fix).toEqual({ says: "Let ollama/qwen write the script", ops: [{ op: "tool", node: "script", tools: ["ollama/qwen"] }] });
  });
  test("no GPU: nothing to change, only to wait", () => {
    const d = diagnose(node({ node: "video", tools: ["sdcpp/minimax-h3"], offered: ["sdcpp/minimax-h3"], errors: ["video-0002: no GPU for MiniMax H3: all backends busy"] }));
    expect(d.says).toMatch(/No GPU was free/u);
    expect(d.fix).toBeUndefined();
  });
  test("a tool that is not installed or not running: offer the next one the node takes", () => {
    const d = diagnose(node({ node: "tts", tools: ["mlx/maya2"], offered: ["mlx/kokoro", "mlx/maya2", "mock/tts"], errors: ["-: mlx/maya2: sidecars/.venv is not there"] }));
    expect(d.says).toBe("The tts node's tool, mlx/maya2, is not set up on this machine.");
    expect(d.fix?.ops).toEqual([{ op: "tool", node: "tts", tools: ["mlx/kokoro"] }]);
  });
  test("anything else: the node and the first line of what it said, without the stack", () => {
    const d = diagnose(node({ node: "render", errors: ["render-0000: Chrome exited with code 9\n    at launch (browser.ts:10)"] }));
    expect(d.says).toBe("The render node failed: Chrome exited with code 9");
    expect(d.fix).toBeUndefined();
  });
  test("a mock tool is never offered as the fix", () => {
    const d = diagnose(node({ node: "tts", tools: ["mlx/kokoro"], offered: ["mlx/kokoro", "mock/tts"], errors: ["-: mlx/kokoro: sidecars/.venv is not there"] }));
    expect(d.fix).toBeUndefined();
  });
});

describe("a failed node the recipe added (ADR 0049)", () => {
  const dir = mkdtempSync(join(tmpdir(), "diag-node-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  test("is named by its own id, with its own errors and a fix that changes that node", async () => {
    const folded = applyOps({ ...(await loadProfile("profiles/mock.yaml")), animate: "all" }, [
      { op: "tool", node: "video", tools: ["mock/video"] }, { op: "tool", node: "finish", tools: ["mock/finish"] },
      { op: "add-node", like: "finish", tools: ["comfy/finish"] },
    ]);
    if (!folded.ok) throw new Error(folded.message);
    writeRecipe(join(dir, "recipes", "broken.yaml"), "broken", folded.recipe);
    const db = createDb(join(dir, "m.db"));
    mkdirSync(join(dir, "runs", "run_bad"), { recursive: true });
    const lines: string[] = [];
    // No ComfyUI anywhere, whatever this machine has: a checkout with one installed would start it, and wait on the heavy lock.
    const had = { url: process.env["AVS_COMFY_URL"], dir: process.env["AVS_COMFY_DIR"] };
    delete process.env["AVS_COMFY_URL"];
    process.env["AVS_COMFY_DIR"] = join(dir, "no-comfy");
    const result = await runPipeline({
      db, profile: folded.recipe, profileId: "broken", format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_bad", workDir: join(dir, "run_bad"), artifactsDir: join(dir, "art"), seed: 0, topic: "t", targetMinutes: 1,
      onEvent: (e) => lines.push(JSON.stringify(e)),
    });
    if (had.url !== undefined) process.env["AVS_COMFY_URL"] = had.url;
    if (had.dir === undefined) delete process.env["AVS_COMFY_DIR"]; else process.env["AVS_COMFY_DIR"] = had.dir;
    expect(result.failed[0]?.stage).toBe("finish-2");
    writeFileSync(join(dir, "runs", "run_bad", "run.log"), [...lines, JSON.stringify({ kind: "run:end", status: "failed" })].join("\n"));
    const d = await diagnosisOf(db, "run_bad", { runsDir: join(dir, "runs"), recipesDir: join(dir, "recipes") });
    expect(d?.node).toBe("finish-2");
    expect(d?.says).toBe("The finish-2 node's tool, comfy/finish, is not set up on this machine.");
    expect(d?.fix).toBeUndefined(); // the only other Finish tool is a mock
  });
});
