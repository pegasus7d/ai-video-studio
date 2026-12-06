/**
 * Can a 7B turn a VAGUE instruction into a correct op set?
 *
 * Everything in the agent plan rests on this. Kept so it can be RE-RUN: the first
 * result (30% usable) measures one prompt and one schema, not the model's ceiling,
 * and the obvious next variants — cap the op count, let it ask instead of guess,
 * give it the shot text — each need the same harness to be comparable.
 *
 * Run: bun run scripts/experiments/agent-ops-eval.ts <path-to-timeline.json>
 * Record every result in docs/experiments.md, including the ones that get worse.
 */
import { chat, type JsonSchema } from "@shared/ollama.ts";
import { checkOp } from "@shared/edit-check.ts";
import { EditOp } from "@core/edits.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

const TIMELINE = process.argv[2]!;
const t = JSON.parse(await Bun.file(TIMELINE).text()) as {
  segments: Array<{ shots: Array<{ id: string; startMs: number; durationMs: number }>;
                    captions: Array<{ text: string; startMs: number }> }>;
};
const seg = t.segments[0]!;
const shots: ShotFacts[] = seg.shots.map((s) => ({
  id: s.id, startMs: s.startMs, durationMs: s.durationMs,
  cues: seg.captions.filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
    .map((c) => c.text),
}));

const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    ops: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["retime", "cut", "motion", "level"] },
          shot: { type: "integer", description: "1-based shot number" },
          seconds: { type: "number" },
          preset: { type: "string", enum: ["still", "zoomIn", "zoomOut", "panLeft", "panRight"] },
          gainDb: { type: "number" },
        },
        required: ["op", "shot"],
      },
    },
  },
  required: ["ops"],
};

const catalogue = shots.map((s, i) =>
  `${i + 1}. ${(s.durationMs / 1000).toFixed(1)}s — "${s.cues.slice(0, 9).join(" ")}"`).join("\n");

const SYSTEM =
  "You convert an editing instruction into operations on a narrated video made of " +
  "still shots. Reply ONLY with the schema. Use 1-based shot numbers from the list. " +
  "retime sets an ABSOLUTE duration in seconds. Never invent a shot number.";

/** 20 vague utterances: the ones the deterministic router deliberately refuses. */
const CORPUS: Array<[string, (ops: unknown[]) => boolean]> = [
  ["make it punchier", (o) => o.length >= 2],
  ["the middle drags", (o) => o.length >= 1],
  ["tighten the opening", (o) => o.length >= 1],
  ["slow everything down", (o) => o.length >= 2],
  ["this feels like slides", (o) => o.length >= 1],
  ["give the first shot more room", (o) => o.length >= 1],
  ["the last shot is too short", (o) => o.length >= 1],
  ["lose the weakest shot", (o) => o.some((x) => (x as {op:string}).op === "cut")],
  ["add some movement throughout", (o) => o.some((x) => (x as {op:string}).op === "motion")],
  ["make the opening hold still", (o) => o.some((x) => (x as {op:string}).op === "motion")],
  ["turn the narration down a bit", (o) => o.some((x) => (x as {op:string}).op === "level")],
  ["the ending feels rushed", (o) => o.length >= 1],
  ["too much zooming", (o) => o.some((x) => (x as {op:string}).op === "motion")],
  ["cut it down, it's too long", (o) => o.some((x) => (x as {op:string}).op === "cut")],
  ["let the rain shot breathe", (o) => o.length >= 1],
  ["punch up the first half", (o) => o.length >= 1],
  ["everything after the middle is slow", (o) => o.length >= 1],
  ["make the quiet parts quieter", (o) => o.some((x) => (x as {op:string}).op === "level")],
  ["drop the dullest bit", (o) => o.some((x) => (x as {op:string}).op === "cut")],
  ["more dynamic overall", (o) => o.length >= 1],
];

let usable = 0, shaped = 0, totalMs = 0;
console.log(`\n${shots.length} shots. ${CORPUS.length} vague utterances.\n`);

for (const [utterance, expectation] of CORPUS) {
  const started = Date.now();
  let ops: unknown[] = [];
  let note = "";
  try {
    const raw = await chat({
      model: "qwen2.5:7b-instruct", system: SYSTEM, schema: SCHEMA, temperature: 0.2,
      prompt: `Shots:\n${catalogue}\n\nInstruction: ${utterance}`,
    });
    ops = (JSON.parse(raw) as { ops?: unknown[] }).ops ?? [];
  } catch (err) { note = `parse/call failed: ${String(err).slice(0, 40)}`; }
  const ms = Date.now() - started;
  totalMs += ms;

  // Does each op survive OUR validation, which is what would actually run?
  const valid = ops.filter((o) => {
    const r = o as { shot?: number };
    const id = `shot-${String((r.shot ?? 0) - 1).padStart(4, "0")}`;
    const parsed = EditOp.safeParse({ ...(o as object), shot: id });
    return parsed.success && checkOp(parsed.data, shots) === undefined;
  });

  const shapedOk = ops.length > 0 && valid.length === ops.length;
  const usableOk = shapedOk && expectation(valid);
  if (shapedOk) shaped++;
  if (usableOk) usable++;
  console.log(
    `${usableOk ? "ok  " : shapedOk ? "~   " : "FAIL"} ${(ms / 1000).toFixed(1)}s  ` +
    `${ops.length} ops (${valid.length} valid)  ${utterance}${note === "" ? "" : "  " + note}`,
  );
}

console.log(
  `\nshaped & valid: ${shaped}/${CORPUS.length} (${(shaped / CORPUS.length * 100).toFixed(0)}%)` +
  `\nusable:         ${usable}/${CORPUS.length} (${(usable / CORPUS.length * 100).toFixed(0)}%)` +
  `\navg per turn:   ${(totalMs / CORPUS.length / 1000).toFixed(1)}s\n`,
);
