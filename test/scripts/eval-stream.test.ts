import { describe, expect, test } from "bun:test";
import { runStream, STREAM_CASES } from "@scripts/eval-stream.ts";

/**
 * The `stream` corpus through the oracle (plan 07 E9.1): six `edit` turns, watched
 * over the real SSE route while they run, then replayed from their rows once the
 * server has forgotten them. Exact, so it runs in `bun run check`; the qwen run is
 * the same harness with a model that also says `why`.
 */
describe("stream, through the oracle", () => {
  test("six turns: every row streamed, in order, replay equal, first event within 500 ms", async () => {
    const score = await runStream({ caller: "oracle" });
    expect(STREAM_CASES).toHaveLength(6);
    expect(score.failures).toEqual([]);
    expect(score.passed).toBe(6);
    expect(score.rows.streamed).toBe(score.rows.total);
    expect(score.rows.total).toBeGreaterThan(6);
  });
});
