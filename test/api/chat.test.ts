import { describe, expect, test } from "bun:test";
import { replyTo, type ChatContext, type ChatMessage } from "@api/chat-reply.ts";

/**
 * One text box, many jobs. This turns an utterance into the MESSAGE that answers it.
 *
 * Kept pure and separate from the route so it can be tested without spawning a
 * render or touching a database. The route's job is to find the context and act on
 * the decision; the decision itself is this.
 *
 * The rule that keeps the stream honest (ADR 0010's spirit): a message carries a
 * REFERENCE, never a copy of pipeline state. A `run` message holds a runId and
 * nothing else, so what it renders is always the current truth of that run.
 */
const ctx = (over: Partial<ChatContext> = {}): ChatContext => ({
  hasRun: true,
  runId: "run_a",
  shots: [
    { id: "shot-0000", startMs: 0, durationMs: 4000, cues: ["the", "city"] },
    { id: "shot-0001", startMs: 4000, durationMs: 6000, cues: ["forgot", "him"] },
  ],
  busy: false,
  ...over,
});

describe("generate", () => {
  test("a topic becomes a generate message carrying the topic, not the sentence", () => {
    const m = replyTo("make a video about the Antikythera mechanism", ctx({ hasRun: false }));
    expect(m.kind).toBe("generate");
    expect(m.kind === "generate" ? m.topic : "").toBe("the Antikythera mechanism");
  });

  test("a render already running refuses a second rather than thrashing the machine", () => {
    // Three concurrent renders put this 16 GB machine into swap. The Governor is
    // per-process, so nothing below the API can prevent it — only this can.
    const m = replyTo("make a video about Voyager 1", ctx({ busy: true, hasRun: false }));
    expect(m.kind).toBe("refused");
    expect(m.kind === "refused" ? m.reason : "").toContain("already");
  });
});

describe("edit", () => {
  test("a parseable edit comes back staged, with the op described in English", () => {
    const m = replyTo("make shot 2 nine seconds", ctx());
    expect(m.kind).toBe("staged");
    expect(m.kind === "staged" ? m.described[0] : "").toBe("Shot 2 runs 9s");
  });

  test("an impossible edit is refused with its reason, before anything is written", () => {
    const m = replyTo("make shot 2 one second", ctx());
    expect(m.kind).toBe("refused");
    expect(m.kind === "refused" ? m.reason : "").toContain("speech cannot be trimmed");
  });

  test("editing is allowed while a render runs — it costs nothing until you render", () => {
    expect(replyTo("cut shot 1", ctx({ busy: true })).kind).toBe("staged");
  });
});

describe("show me things", () => {
  test.each([
    ["show me the frames", "frames"],
    ["show me the shots", "shots"],
  ] as ReadonlyArray<readonly [string, ChatMessage["kind"]]>)("%p -> %p", (utterance, kind) => {
    expect(replyTo(utterance, ctx()).kind).toBe(kind);
  });

  test("a frames message carries only a runId — never a copy of the frames", () => {
    const m = replyTo("show me the frames", ctx());
    expect(m.kind === "frames" ? m.runId : "").toBe("run_a");
  });
});

describe("render", () => {
  test("refuses when nothing is staged, rather than re-rendering the same video", () => {
    const m = replyTo("render it", ctx());
    expect(m.kind).toBe("refused");
    expect(m.kind === "refused" ? m.reason : "").toContain("nothing staged");
  });

  test("renders from the current head when there is one", () => {
    const m = replyTo("render it", ctx({ head: "node1" }));
    expect(m.kind).toBe("render");
    expect(m.kind === "render" ? m.atNode : "").toBe("node1");
  });

  test("refuses while another render is going", () => {
    expect(replyTo("render it", ctx({ head: "node1", busy: true })).kind).toBe("refused");
  });
});

describe("what it cannot do", () => {
  test("a vague instruction says so plainly instead of guessing", () => {
    const m = replyTo("make it punchier", ctx());
    expect(m.kind).toBe("needs-model");
  });

  test("and names something that WOULD work, so the person is not stuck", () => {
    const m = replyTo("make it punchier", ctx());
    expect(m.kind === "needs-model" ? m.hint : "").toContain("shot");
  });

  test("an empty line is ignored, not answered", () => {
    expect(replyTo("   ", ctx()).kind).toBe("ignored");
  });
});

describe("an edit with no video to edit", () => {
  /**
   * Typing "make shot 2 seven seconds" with no run answered "I can't do that yet —
   * try 'make shot 2 seven seconds'". The hint repeated the instruction verbatim,
   * because the router cannot route an edit without a run and the fallthrough blamed
   * the model. Found by typing it into the page.
   */
  const noRun = ctx({ hasRun: false, shots: [] });

  test("says there is no video yet, rather than blaming the model", () => {
    const m = replyTo("make shot 2 seven seconds", noRun);
    expect(m.kind).toBe("refused");
  });

  test("and tells them what to do instead", () => {
    const m = replyTo("cut shot 4", noRun);
    expect(m.kind === "refused" ? m.reason : "").toMatch(/make a video|no video/iu);
  });

  test("a genuinely vague instruction still needs the model, run or not", () => {
    expect(replyTo("make it punchier", noRun).kind).toBe("needs-model");
  });

  test("with a run, an edit still stages normally", () => {
    expect(replyTo("cut shot 1", ctx()).kind).toBe("staged");
  });
});

describe("animated or not", () => {
  test("the words choose the renderer, and the reply says which", () => {
    const m = replyTo("make an animated video about Voyager 1", ctx({ hasRun: false }));
    expect(m.kind).toBe("generate");
    expect(m.kind === "generate" ? m.animated : false).toBe(true);
  });

  test("a plain request stays on the renderer that finishes in minutes", () => {
    const m = replyTo("make a video about Voyager 1", ctx({ hasRun: false }));
    expect(m.kind === "generate" ? m.animated : true).toBe(false);
  });

  test("the topic is the subject either way", () => {
    const a = replyTo("make an animated video about Voyager 1", ctx({ hasRun: false }));
    const b = replyTo("make a video about Voyager 1", ctx({ hasRun: false }));
    expect(a.kind === "generate" ? a.topic : "").toBe("Voyager 1");
    expect(b.kind === "generate" ? b.topic : "").toBe("Voyager 1");
  });
});
