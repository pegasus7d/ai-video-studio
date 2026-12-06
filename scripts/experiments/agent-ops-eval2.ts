/**
 * Round two, after round one measured the WRONG THING.
 *
 * Round one scored 30% usable and concluded a 7B cannot turn a vague instruction
 * into a correct edit. That conclusion was unsound. Three faults, in order of how
 * much they cost:
 *
 * 1. The model was asked for something the vocabulary cannot express. `checkOp`
 *    refuses a retime shorter than the shot's narration, and every shot's duration
 *    ALREADY EQUALS its narration — so a shot can only ever be made LONGER. Half the
 *    corpus ("make it punchier", "tighten the opening", "cut it down") means shorten,
 *    and nothing the model could have said would have passed. A human editor with
 *    this op set would fail those too.
 * 2. The op array had no `maxItems`, and nothing asked for restraint. Told to make a
 *    video punchier the model emitted one op per shot — eleven of them. A cap is not
 *    a trick, it is the instruction a person would give.
 * 3. There was no way to ASK. "Which part drags?" is the correct answer to "the
 *    middle drags", and the schema had no slot for it, so the model had to guess.
 *
 * This run fixes all three and, more importantly, PRINTS WHY each op was refused.
 * Round one could not say, which is why it took a second look to notice that its
 * headline finding was an artefact of its own prompt.
 *
 * Run: bun run scripts/experiments/agent-ops-eval2.ts <path-to-timeline.json>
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
    ask: { type: "string", description: "A single clarifying question. Use when the instruction does not say which shots to change. Leave empty if you are acting." },
    ops: {
      type: "array",
      maxItems: 3,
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
  "- Change as FEW shots as possible. At most three operations. Picking the two shots",
  "  that matter beats touching every shot.",
  "- If the instruction does not tell you WHICH shots to change, do not guess:",
  "  return no ops and ask one short question instead.",
  "- Use 1-based shot numbers from the list. Never invent a shot number.",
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
