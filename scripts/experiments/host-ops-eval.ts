/**
 * The same twenty utterances, the same film, the same predicates — a HOST agent
 * holding the loop and calling our tools, instead of the local 7B.
 *
 * The point is not to beat the 7B. It is to find out whether the TOOL SURFACE is
 * right before any local number is worth reading: if a frontier model with good
 * tools cannot do the job, the tools are wrong and no model will rescue them.
 *
 * Methodological note, because it matters when reading the number: the answers were
 * produced by the host agent that also wrote this harness. The SCORING is objective —
 * `checkOp` and eval3's predicates, unchanged — but the answers are not blind. Treat
 * this as "the surface permits a competent answer", not as a model comparison.
 *
 * Run: bun run scripts/experiments/host-ops-eval.ts <timeline.json> <answers.json>
 */
import { checkOp } from "@shared/edit-check.ts";
import { EditOp } from "@core/edits.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

const t = JSON.parse(await Bun.file(process.argv[2]!).text()) as {
  segments: Array<{
    shots: Array<{ id: string; startMs: number; durationMs: number }>;
    captions: Array<{ text: string; startMs: number }>;
  }>;
};
const seg = t.segments[0]!;
const shots: ShotFacts[] = seg.shots.map((s) => ({
  id: s.id, startMs: s.startMs, durationMs: s.durationMs,
  cues: seg.captions
    .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
    .map((c) => c.text),
}));

type Op = { op: string; shot: number; seconds?: number; preset?: string; gainDb?: number };
const answers = JSON.parse(await Bun.file(process.argv[3]!).text()) as
  Array<{ u: string; ask: string; ops: Op[] }>;

// eval3's predicates, copied unchanged. A corpus that moves between rounds is how
// this project got 30%, 15% and 85% from one model.
const EXPECT: Record<string, (o: Op[], a: string) => boolean> = {
  "make it punchier": (o, a) => a !== "" || o.length > 0,
  "the middle drags": (o, a) => a !== "" || o.length > 0,
  "tighten the opening": (o, a) => a !== "" || o.length > 0,
  "more dynamic overall": (o, a) => a !== "" || o.some((x) => x.op === "motion"),
  "punch up the first half": (o, a) => a !== "" || o.length > 0,
  "drop the dullest bit": (o, a) => a !== "" || o.some((x) => x.op === "cut"),
  "lose the weakest shot": (o, a) => a !== "" || o.some((x) => x.op === "cut"),
  "everything after the middle is slow": (o, a) => a !== "" || o.length > 0,
  "slow everything down": (o) => o.length > 0 && o.every((x) => x.op === "retime"),
  "this feels like slides": (o) => o.some((x) => x.op === "motion"),
  "give the first shot more room": (o) => o.some((x) => x.shot === 1),
  "the last shot is too short": (o) => o.some((x) => x.shot === shots.length),
  "add some movement throughout": (o) => o.some((x) => x.op === "motion"),
  "make the opening hold still": (o) => o.some((x) => x.op === "motion" && x.shot <= 2),
  "turn the narration down a bit": (o) => o.some((x) => x.op === "level"),
  "the ending feels rushed": (o) => o.some((x) => x.shot >= shots.length - 1),
  "too much zooming": (o) => o.some((x) => x.op === "motion"),
  "cut it down, it's too long": (o) => o.some((x) => x.op === "cut"),
  "let the rain shot breathe": (o) => o.length > 0,
  "make the quiet parts quieter": (o) => o.some((x) => x.op === "level"),
};

let usable = 0, asked = 0, invalid = 0;
const refusals = new Map<string, number>();

for (const { u, ask, ops } of answers) {
  // 1-based index to the shot id the vocabulary uses.
  const typed = ops.map((o) => {
    const id = shots[o.shot - 1]?.id ?? `shot-${String(o.shot).padStart(4, "0")}`;
    const { shot: _n, ...rest } = o;
    return EditOp.safeParse({ ...rest, shot: id });
  });
  const bad = typed.filter((p) => !p.success).length;
  const checked = typed
    .filter((p) => p.success)
    .map((p) => checkOp(p.data, shots))
    .filter((r) => r !== undefined);
  for (const r of checked) refusals.set(r.code, (refusals.get(r.code) ?? 0) + 1);

  const legal = bad === 0 && checked.length === 0;
  const meets = EXPECT[u]?.(ops, ask) ?? false;
  const ok = legal && meets;
  if (ok) usable += 1;
  if (ask !== "") asked += 1;
  if (!legal) invalid += 1;

  const mark = ok ? "ok  " : "FAIL";
  const what = ask !== "" ? `ASK "${ask.slice(0, 44)}…"` : `${ops.length} ops`;
  console.log(`${mark} ${what.padEnd(52)} ${u}`);
}

console.log(`\nusable ${usable}/${answers.length} (${Math.round(100 * usable / answers.length)}%)`);
console.log(`asked  ${asked}`);
console.log(`illegal ops in ${invalid} answers`);
if (refusals.size > 0) console.log("refusals:", Object.fromEntries(refusals));
