import { describe, expect, test } from "bun:test";
import { diagnose } from "@shared/diagnose.ts";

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
