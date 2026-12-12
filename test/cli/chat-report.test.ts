import { describe, expect, test } from "bun:test";
import { renderChat } from "@cli/chat-report.ts";
import type { ChatFacts } from "@api/chat-debug.ts";

/** What a person reads when they paste a chat link. Problems last, and impossible to miss. */
const facts: ChatFacts = {
  chat: {
    id: "thr_x", title: "volcanoes", link: "http://127.0.0.1:4321/#/t/thr_x",
    createdAt: Date.parse("2026-12-12T18:00:00Z"), updatedAt: Date.parse("2026-12-12T18:01:00Z"), deleted: false,
  },
  turns: [
    { seq: 0, role: "you", text: "make a short about volcanoes", attachments: ["a.png"] },
    { seq: 1, role: "studio", attachments: [], kind: "run", runId: "run_v", topic: "volcanoes", shape: "9:16 vertical", animate: "all" },
    { seq: 2, role: "studio", attachments: [], kind: "refused", reason: "one at a time" },
  ],
  runs: [{
    runId: "run_v", profile: "fast-animated", animate: "all", status: "failed", modelCalls: 3,
    stages: [{ stage: "image", providerId: "mlx/flux", status: "failed", planned: 2, produced: 1, reused: 0, failed: 1,
      durationMs: 4200, errors: ["image-0001: sidecar died"], notes: ["photo a.png (0.64)"] }],
    failedTools: [{ tool: "check_film", code: "E_NOFILM", detail: "no film" }],
    outputs: [{ path: "/o/render.mp4", exists: true, durationMs: 30500 }],
  }],
  problems: ["turn 2 refused: one at a time", "run_v failed"],
};

describe("renderChat", () => {
  const text = renderChat(facts);

  test("the chat itself: id, title, link", () => {
    expect(text).toContain("thr_x");
    expect(text).toContain("volcanoes");
    expect(text).toContain("http://127.0.0.1:4321/#/t/thr_x");
  });

  test("every turn: who said what, attachments, the reply kind and its run", () => {
    expect(text).toContain("make a short about volcanoes");
    expect(text).toContain("a.png");
    expect(text).toMatch(/run\s.*run_v/u);
    expect(text).toContain("9:16 vertical");
    expect(text).toContain("refused: one at a time");
  });

  test("each run: profile, stage counts, errors, notes, tools, output", () => {
    expect(text).toContain("fast-animated");
    expect(text).toMatch(/image.*mlx\/flux.*2 planned.*1 made.*0 reused.*1 failed.*4\.2s/u);
    expect(text).toContain("sidecar died");
    expect(text).toContain("photo a.png (0.64)");
    expect(text).toContain("3 model calls");
    expect(text).toContain("check_film");
    expect(text).toContain("/o/render.mp4");
    expect(text).toContain("30.5s");
  });

  test("problems come last", () => {
    const at = text.indexOf("problems");
    expect(at).toBeGreaterThan(text.indexOf("/o/render.mp4"));
    expect(text.slice(at)).toContain("run_v failed");
  });

  test("a clean chat says so rather than printing an empty heading", () => {
    expect(renderChat({ ...facts, problems: [] })).toContain("none");
  });
});
