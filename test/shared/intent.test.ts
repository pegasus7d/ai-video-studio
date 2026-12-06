import { describe, expect, test } from "bun:test";
import { routeIntent, type Intent, type IntentContext } from "@shared/intent.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * The corpus. This is the riskiest-assumption experiment for the whole chat plan:
 * ONE text box has to serve "make a video about X", "make shot 3 longer", "show me
 * the frames" and "why was that slow", and a model is unavailable most of the time
 * the user is looking at the screen — a render holds 6.5 GB for ten to thirty
 * minutes and qwen's 4.8 GB will not fit beside it.
 *
 * So the question is not "can an LLM route this" but "how much does a deterministic
 * router handle unaided". If the answer is low, this is a command box with chips and
 * should be designed as one. The hit rate at the bottom of this file is the finding.
 */
const shots: ShotFacts[] = [
  { id: "shot-0000", startMs: 0, durationMs: 4000, cues: ["the", "city", "forgot"] },
  { id: "shot-0001", startMs: 4000, durationMs: 6000, cues: ["him", "entirely"] },
  { id: "shot-0002", startMs: 10000, durationMs: 5000, cues: ["rain", "fell"] },
];
const withRun: IntentContext = { shots, hasRun: true };
const noRun: IntentContext = { shots: [], hasRun: false };

/** Every utterance, its context, and the intent kind it must produce. */
type Kind = Intent["kind"];
const CORPUS: ReadonlyArray<readonly [string, IntentContext, Kind]> = [
  // generate — the thing neither page could do until tonight
  ["make a video about the Antikythera mechanism", noRun, "generate"],
  ["make a video about the siege of Leningrad", withRun, "generate"],
  ["create a short about deep sea mining", noRun, "generate"],
  ["generate a video about the Blitz", noRun, "generate"],
  ["make me a documentary about Voyager 1", noRun, "generate"],
  ["/run the fall of Constantinople", noRun, "generate"],

  // edit — delegated to the deterministic parser
  ["make shot 2 seven seconds", withRun, "edit"],
  ["shot 3 = 4.5s", withRun, "edit"],
  ["make shot 1 two seconds longer", withRun, "edit"],
  ["cut shot 2", withRun, "edit"],
  ["delete shot 3", withRun, "edit"],
  ["shot 1 zoom in", withRun, "edit"],
  ["pan left on shot 2", withRun, "edit"],
  ["shot 2 quieter", withRun, "edit"],
  ["shot 3 at -6db", withRun, "edit"],
  ['in shot 1 change "city" to "town"', withRun, "edit"],
  ["shot 2 hold still", withRun, "edit"],
  ["make shot 3 twelve seconds", withRun, "edit"],

  // render
  ["render it", withRun, "render"],
  ["render", withRun, "render"],
  ["go ahead", withRun, "render"],
  ["do it", withRun, "render"],
  ["/render", withRun, "render"],

  // show me things
  ["show me the frames", withRun, "frames"],
  ["see the frames", withRun, "frames"],
  ["/frames", withRun, "frames"],
  ["show me the shots", withRun, "shots"],
  ["list the shots", withRun, "shots"],
  ["/shots", withRun, "shots"],

  // history
  ["undo", withRun, "undo"],
  ["undo that", withRun, "undo"],
  ["/undo", withRun, "undo"],

  // explain
  ["why was that so slow", withRun, "explain"],
  ["how long did that take", withRun, "explain"],
  ["why is this slow", withRun, "explain"],
  ["/why", withRun, "explain"],

  // genuinely needs a model — these MUST return unknown, not a guess
  ["make it punchier", withRun, "unknown"],
  ["the bit where he's running in the rain should be longer", withRun, "unknown"],
  ["tighten the opening", withRun, "unknown"],
  ["fix the ending", withRun, "unknown"],
  ["this feels like slides", withRun, "unknown"],
  ["add a lower third with his name", withRun, "unknown"],
  ["make the whole thing calmer", withRun, "unknown"],
  ["something is off about the pacing", withRun, "unknown"],
];

describe("routeIntent", () => {
  test.each(CORPUS.map(([u, c, k]) => [u, c, k] as const))(
    "%p", (utterance, ctx, kind) => {
      expect(routeIntent(utterance, ctx).kind).toBe(kind);
    },
  );
});

describe("what it refuses to guess", () => {
  test("an edit naming no shot does not become an edit", () => {
    expect(routeIntent("make it seven seconds", withRun).kind).toBe("unknown");
  });

  test("an edit with no run to edit is not an edit", () => {
    expect(routeIntent("cut shot 2", noRun).kind).not.toBe("edit");
  });

  test("render with nothing staged is not a render", () => {
    expect(routeIntent("render it", noRun).kind).not.toBe("render");
  });

  test("empty input is unknown, not a crash", () => {
    expect(routeIntent("   ", withRun).kind).toBe("unknown");
  });
});

describe("the generate intent carries the topic, not the whole sentence", () => {
  test("strips the lead-in", () => {
    const got = routeIntent("make a video about the Antikythera mechanism", noRun);
    expect(got.kind === "generate" ? got.topic : "").toBe("the Antikythera mechanism");
  });

  test("a slash form takes everything after the verb", () => {
    const got = routeIntent("/run the fall of Constantinople", noRun);
    expect(got.kind === "generate" ? got.topic : "").toBe("the fall of Constantinople");
  });
});

/**
 * The finding. Printed rather than merely asserted, because the NUMBER is the
 * deliverable — it decides whether this product is a chat or a command box.
 */
describe("hit rate", () => {
  test("deterministic routing covers enough of the corpus to carry the product", () => {
    const routable = CORPUS.filter(([, , kind]) => kind !== "unknown");
    const hits = routable.filter(([u, c, kind]) => routeIntent(u, c).kind === kind);
    const rate = hits.length / routable.length;
    // eslint-disable-next-line no-console
    console.log(
      `\n  deterministic hit rate: ${hits.length}/${routable.length} ` +
      `(${(rate * 100).toFixed(0)}%) of routable utterances; ` +
      `${CORPUS.length - routable.length} deliberately left to the model\n`,
    );
    expect(rate).toBeGreaterThanOrEqual(0.8);
  });

  test("and never mistakes a model-needing utterance for a routable one", () => {
    // A false positive is worse than a miss: it costs a render.
    const vague = CORPUS.filter(([, , kind]) => kind === "unknown");
    for (const [u, c] of vague) expect(routeIntent(u, c).kind).toBe("unknown");
  });
});
