import { describe, expect, test } from "bun:test";
import { precisionRecall, runJudge } from "@scripts/eval-judge.ts";

describe("the judge corpus", () => {
  test("its own labels pass it, whole", async () => {
    const s = await runJudge({ caller: "oracle", log: () => {} });
    expect(s.total).toBeGreaterThan(40);
    expect(s.passed).toBe(s.total);
  });
  test("precision counts false alarms, recall counts misses", () => {
    expect(precisionRecall([[true, true], [true, false], [false, true], [true, true], [false, false]])).toBe("precision 67 % (2/3) · recall 67 % (2/3)");
    expect(precisionRecall([[false, false]])).toBe("precision – · recall –");
  });
});
