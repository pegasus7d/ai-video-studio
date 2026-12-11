/**
 * The editor agent, through the real loop, against the frozen corpus.
 *
 * Every earlier round called `chat()` directly with a bespoke prompt. This one goes
 * through what SHIPS — the pack, `localModel`, `direct()`, `propose_edit`, `checkOp`
 * — so the number is about the product rather than about a script. That is the whole
 * point of the harness: round one, two and three differed by harness, not by model,
 * and gave 30%, 15% and 85%.
 *
 * Run: bun run scripts/eval-editor.ts <timeline.json>
 */
import { loadPack } from "@core/agent-pack.ts";
import { direct } from "@core/agent-run.ts";
import { budgetOf, erase, type ToolContext } from "@core/tool.ts";
import { localModel } from "@shared/local-director.ts";
import proposeEdit from "@tools/propose_edit.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";

const t = JSON.parse(await Bun.file(process.argv[2]!).text()) as {
  segments: Array<{
    shots: Array<{ id: string; startMs: number; durationMs: number }>;
    captions: Array<{ text: string; startMs: number }>;
  }>;
};
const seg = t.segments[0]!;
const facts = seg.shots.map((s) => ({
  id: s.id, startMs: s.startMs, durationMs: s.durationMs,
  cues: seg.captions
    .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
    .map((c) => c.text),
}));

// The floor is IN the catalogue. Round one withheld it and then counted the model
// wrong for not knowing it.
const catalogue = facts.map((s) =>
  `${s.id}  ${(s.durationMs / 1000).toFixed(1)}s (min ${(s.durationMs / 1000).toFixed(1)}s) — ` +
  `"${s.cues.slice(0, 9).join(" ")}"`).join("\n");

const CORPUS: Array<[string, (ops: Op[], ask: string) => boolean]> = [
  ["make it punchier", (o, a) => a !== "" || o.length > 0],
  ["the middle drags", (o, a) => a !== "" || o.length > 0],
  ["tighten the opening", (o, a) => a !== "" || o.length > 0],
  ["more dynamic overall", (o, a) => a !== "" || o.some((x) => x.op === "motion")],
  ["punch up the first half", (o, a) => a !== "" || o.length > 0],
  ["drop the dullest bit", (o, a) => a !== "" || o.some((x) => x.op === "cut")],
  ["lose the weakest shot", (o, a) => a !== "" || o.some((x) => x.op === "cut")],
  ["everything after the middle is slow", (o, a) => a !== "" || o.length > 0],
  ["slow everything down", (o) => o.length > 0 && o.every((x) => x.op === "retime")],
  ["this feels like slides", (o) => o.some((x) => x.op === "motion")],
  ["give the first shot more room", (o) => o.some((x) => x.shot === facts[0]!.id)],
  ["the last shot is too short", (o) => o.some((x) => x.shot === facts.at(-1)!.id)],
  ["add some movement throughout", (o) => o.some((x) => x.op === "motion")],
  ["make the opening hold still", (o) => o.some((x) => x.op === "motion" && x.shot === facts[0]!.id)],
  ["turn the narration down a bit", (o) => o.some((x) => x.op === "level")],
  ["the ending feels rushed", (o) => o.some((x) => x.shot === facts.at(-1)!.id)],
  ["too much zooming", (o) => o.some((x) => x.op === "motion")],
  ["cut it down, it's too long", (o) => o.some((x) => x.op === "cut")],
  ["let the rain shot breathe", (o, a) => a !== "" || o.length > 0],
  ["make the quiet parts quieter", (o) => o.some((x) => x.op === "level")],
];
interface Op { op: string; shot: string }

const pack = loadPack("agents", "editor");
const dbPath = join(mkdtempSync(join(tmpdir(), "eval-editor-")), "m.db");
createDb(dbPath);
const kit = [erase(proposeEdit)];

const ctx = (): ToolContext => ({
  caller: "editor", busy: () => false, budget: budgetOf(1), dbPath,
});

let usable = 0, asked = 0, refused = 0, totalMs = 0;
console.log(`\n${facts.length} shots · ${CORPUS.length} utterances · pack ${pack.hash.slice(0, 8)} · ${pack.model.id}\n`);

for (const [utterance, expectation] of CORPUS) {
  const started = Date.now();
  const out = await direct({
    request: `${utterance}\n\nThe film:\n${catalogue}`,
    system: pack.template.system,
    tools: kit,
    model: localModel({ system: pack.template.system, tools: kit, model: pack.model.id }),
    ctx: ctx(),
    turnId: `eval_${Date.now().toString(36)}`,
    maxCalls: 3,
    // What the caller knows and the model must not have to transcribe.
    inject: { run: "eval", facts, instruction: utterance },
  });
  const ms = Date.now() - started;
  totalMs += ms;

  const staged = out.calls.find((c) => c.tool === "propose_edit" && c.ok);
  const ops = (((staged?.args ?? {}) as { ops?: Op[] }).ops ?? []);
  const ask = out.question ?? "";
  const ok = expectation(ops, ask);
  if (ok) usable += 1;
  if (out.kind === "ask") asked += 1;
  if (out.kind === "refuse") refused += 1;

  const what = out.kind === "ask" ? `ASK "${ask.slice(0, 40)}…"` : `${out.kind} ${ops.length} ops`;
  console.log(`${ok ? "ok  " : "FAIL"} ${String(ms).padStart(6)}ms  ${what.padEnd(34)} ${utterance}`);
}

console.log(`\nusable  ${usable}/${CORPUS.length} (${Math.round(100 * usable / CORPUS.length)}%)`);
console.log(`asked   ${asked}   refused ${refused}`);
console.log(`per turn ${Math.round(totalMs / CORPUS.length)}ms`);
