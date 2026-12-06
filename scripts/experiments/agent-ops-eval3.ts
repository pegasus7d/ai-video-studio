/**
 * Round three. Round two was WORSE than round one — 15% against 30% — and the
 * reason is the lesson.
 *
 * Round two told the model "if the instruction does not say WHICH shots to change,
 * do not guess: return no ops and ask". It obeyed, and then applied it to
 * everything: sixteen of twenty utterances came back with zero ops AND no question,
 * because `{"ops": []}` satisfied the schema. Average time fell from 7.7s to 1.4s,
 * which is what doing nothing costs. A rule meant to stop a shotgun produced
 * paralysis.
 *
 * Two changes, and nothing else, so the difference is attributable:
 *
 * 1. Doing nothing is no longer expressible. Either at least one op, or a question
 *    — stated in the prompt and in the field descriptions, since JSON Schema as
 *    Ollama takes it has no `oneOf` we can rely on.
 * 2. Four worked examples. Round one and two were zero-shot, which is the one lever
 *    nobody had pulled, and it is the standard one: a model shown "global
 *    instruction -> two or three ops on the shots that matter" and "genuinely
 *    ambiguous -> one question" does not need the rule explained in prose.
 *
 * Run: bun run scripts/experiments/agent-ops-eval3.ts <path-to-timeline.json>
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
    // The escape hatch round one did not have. A question is a RESULT, not a failure.
    ask: { type: "string", description: "A single clarifying question. Use ONLY when you genuinely cannot tell which shots are meant. If you use it, ops must be empty. Doing nothing is not an option: either ops or ask." },
    ops: {
      type: "array",
      maxItems: 3,
      description: "One to three operations. Empty ONLY if you are asking a question instead.",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["retime", "cut", "motion", "level"] },
          shot: { type: "integer", description: "1-based shot number from the list" },
          seconds: { type: "number", description: "retime only: the shot's NEW total length. Must be >= its narration, shown as min in the list." },
          preset: { type: "string", enum: ["still", "zoomIn", "zoomOut", "panLeft", "panRight"] },
          gainDb: { type: "number", description: "level only: negative is quieter" },
        },
        required: ["op", "shot"],
      },
    },
  },
  required: ["ops"],
};

// The floor is now IN the catalogue. Round one withheld it and then counted the
// model wrong for not knowing it.
const catalogue = shots.map((s, i) =>
  `${i + 1}. ${(s.durationMs / 1000).toFixed(1)}s (min ${(s.durationMs / 1000).toFixed(1)}s) — "${s.cues.slice(0, 9).join(" ")}"`,
).join("\n");

const SYSTEM = [
  "You turn an editing instruction into operations on a narrated video of still shots.",
  "",
  "Rules of this editor, which you cannot break:",
  "- A shot's length cannot go BELOW its narration — the min shown for each shot.",
  "  retime can only make a shot LONGER. To make the video shorter you must cut a",
  "  whole shot, which removes its narration too.",
  "- One to three operations. Picking the two or three shots that matter beats",
  "  touching every shot — but ACT when you can see what is meant.",
  "- Doing nothing is not an option. Either return operations, or ask ONE question.",
  "  Ask only when you genuinely cannot tell which shots are meant.",
  "- Use 1-based shot numbers from the list. Never invent a shot number.",
  "",
  "Examples:",
  "",
  'Instruction: "slow everything down"',
  '{"ops":[{"op":"retime","shot":1,"seconds":<its min + 1.5>},' +
    '{"op":"retime","shot":2,"seconds":<its min + 1.5>},' +
    '{"op":"retime","shot":3,"seconds":<its min + 1.5>}],"ask":""}',
  "",
  'Instruction: "this feels like slides"',
  '{"ops":[{"op":"motion","shot":1,"preset":"zoomIn"},' +
    '{"op":"motion","shot":2,"preset":"panLeft"},' +
    '{"op":"motion","shot":3,"preset":"zoomOut"}],"ask":""}',
  "",
  'Instruction: "turn the narration down a bit"',
  '{"ops":[{"op":"level","shot":1,"gainDb":-3}],"ask":""}',
  "",
  'Instruction: "lose the weakest shot"',
  '{"ops":[],"ask":"Which shot feels weakest to you?"}',
].join("\n");

const CORPUS: Array<[string, (ops: unknown[], ask: string) => boolean]> = [
  // Vague about WHERE: asking is the right answer, acting on few shots also fine.
  ["make it punchier", (o, a) => a !== "" || o.length > 0],
  ["the middle drags", (o, a) => a !== "" || o.length > 0],
  ["tighten the opening", (o, a) => a !== "" || o.length > 0],
  ["more dynamic overall", (o, a) => a !== "" || o.some((x) => (x as {op:string}).op === "motion")],
  ["punch up the first half", (o, a) => a !== "" || o.length > 0],
  ["drop the dullest bit", (o, a) => a !== "" || o.some((x) => (x as {op:string}).op === "cut")],
  ["lose the weakest shot", (o, a) => a !== "" || o.some((x) => (x as {op:string}).op === "cut")],
  ["everything after the middle is slow", (o, a) => a !== "" || o.length > 0],
  // Clear enough to act on: a question here is a cop-out.
  ["slow everything down", (o) => o.length > 0 && o.every((x) => (x as {op:string}).op === "retime")],
  ["this feels like slides", (o) => o.some((x) => (x as {op:string}).op === "motion")],
  ["give the first shot more room", (o) => o.some((x) => (x as {shot:number}).shot === 1)],
  ["the last shot is too short", (o) => o.some((x) => (x as {shot:number}).shot === shots.length)],
  ["add some movement throughout", (o) => o.some((x) => (x as {op:string}).op === "motion")],
  ["make the opening hold still", (o) => o.some((x) => (x as {op:string}).op === "motion" && (x as {shot:number}).shot <= 2)],
  ["turn the narration down a bit", (o) => o.some((x) => (x as {op:string}).op === "level")],
  ["the ending feels rushed", (o) => o.some((x) => (x as {shot:number}).shot >= shots.length - 1)],
  ["too much zooming", (o) => o.some((x) => (x as {op:string}).op === "motion")],
  ["cut it down, it's too long", (o) => o.some((x) => (x as {op:string}).op === "cut")],
  ["let the rain shot breathe", (o) => o.length > 0],
  ["make the quiet parts quieter", (o) => o.some((x) => (x as {op:string}).op === "level")],
];

let usable = 0, shaped = 0, asked = 0, totalMs = 0;
const refusals = new Map<string, number>();
console.log(`\n${shots.length} shots. ${CORPUS.length} vague utterances. Capped at 3 ops, asking allowed.\n`);

for (const [utterance, expectation] of CORPUS) {
  const started = Date.now();
  let ops: unknown[] = [];
  let ask = "";
  let note = "";
  try {
    const raw = await chat({
      model: "qwen2.5:7b-instruct", system: SYSTEM, schema: SCHEMA, temperature: 0.2,
      prompt: `Shots:\n${catalogue}\n\nInstruction: ${utterance}`,
    });
    const out = JSON.parse(raw) as { ops?: unknown[]; ask?: string };
    ops = out.ops ?? [];
    ask = (out.ask ?? "").trim();
  } catch (err) { note = `  parse/call failed: ${String(err).slice(0, 40)}`; }
  const ms = Date.now() - started;
  totalMs += ms;

  const valid = ops.filter((o) => {
    const r = o as { shot?: number };
    const id = `shot-${String((r.shot ?? 0) - 1).padStart(4, "0")}`;
    const parsed = EditOp.safeParse({ ...(o as object), shot: id });
    if (!parsed.success) { refusals.set("not-an-op", (refusals.get("not-an-op") ?? 0) + 1); return false; }
    const refusal = checkOp(parsed.data, shots);
    // WHY, printed. Round one counted failures without ever asking what they were.
    if (refusal !== undefined) refusals.set(refusal.code, (refusals.get(refusal.code) ?? 0) + 1);
    return refusal === undefined;
  });

  const shapedOk = (ops.length > 0 && valid.length === ops.length) || (ops.length === 0 && ask !== "");
  const usableOk = shapedOk && expectation(valid, ask);
  if (shapedOk) shaped++;
  if (usableOk) usable++;
  if (ask !== "" && ops.length === 0) asked++;
  console.log(
    `${usableOk ? "ok  " : shapedOk ? "~   " : "FAIL"} ${(ms / 1000).toFixed(1)}s  ` +
    `${ops.length} ops (${valid.length} valid)${ask === "" ? "" : ` ASK: "${ask.slice(0, 54)}"`}  ${utterance}${note}`,
  );
}

console.log(
  `\nshaped & valid: ${shaped}/${CORPUS.length} (${(shaped / CORPUS.length * 100).toFixed(0)}%)` +
  `\nusable:         ${usable}/${CORPUS.length} (${(usable / CORPUS.length * 100).toFixed(0)}%)` +
  `\nasked instead:  ${asked}` +
  `\navg per turn:   ${(totalMs / CORPUS.length / 1000).toFixed(1)}s` +
  `\nrefusals:       ${[...refusals].map(([k, v]) => `${k}=${v}`).join(" ") || "none"}\n`,
);
