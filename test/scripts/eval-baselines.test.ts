import { describe, expect, test } from "bun:test";
import { CORPORA } from "@scripts/eval-corpora.ts";
import { corpusHash, readBaseline } from "@scripts/eval-record.ts";

/**
 * A baseline is about the corpus it was measured on (plan 07 E5). Edit a case, a
 * reference answer or the fixture film, and the accepted number no longer describes
 * it — so `check` says so, as the pack staleness gate does for instructions.
 */
describe("every accepted baseline still describes its corpus", () => {
  for (const c of CORPORA.filter((x) => x.files !== undefined)) {
    test(`${c.id}`, () => {
      const base = readBaseline(c.id);
      if (base === undefined) return;
      expect(`${c.id}: ${base.corpusHash === corpusHash(c.files ?? []) ? "fresh" : "corpus changed — re-run `bun run eval " + c.id + " --repeat 5 --accept`"}`)
        .toBe(`${c.id}: fresh`);
    });
  }
});
