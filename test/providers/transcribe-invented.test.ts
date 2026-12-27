import { expect, test } from "bun:test";
import { runOrThrow } from "@core/sidecar.ts";

/**
 * Whisper writes words over a splash. Its own two limits tell them apart: these are the
 * numbers it gave for real clips (docs/experiments.md), talking and not.
 */
test("words Whisper was not sure of, or repeats, were not said", async () => {
  const said: Array<[string, number, number, boolean]> = [
    ["narration", -0.14, 1.4, true], ["Pim, watch this!", -0.5, 0.67, true], ["the same, another voice", -0.52, 0.67, true],
    ["a heart, over a jump", -2.88, 0.27, false], ["R.G.", -3.1, 0.33, false], ["And the And the", -0.53, 13.36, false], ["I can!", -2.25, 1.18, false], ["S I T I A S", -1.62, 3.26, false],
  ];
  const { stdout } = await runOrThrow("python3", ["-c",
    "import sys,json; sys.path.insert(0,'sidecars'); from mlx_stt import was_said; print(json.dumps([was_said({'avg_logprob':l,'compression_ratio':c}) for _,l,c,_ in json.loads(sys.argv[1])]), file=sys.__stdout__)",
    JSON.stringify(said)]);
  expect(JSON.parse(stdout)).toEqual(said.map((s) => s[3]));
});
