import type { ChatFacts, ChatTurn } from "@api/chat-debug.ts";

/**
 * `avs chat` as a person reads it: the chat, every turn, every run it started,
 * then the problems — last, so they are what the terminal leaves on screen. Pure.
 */
const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;
const when = (ms: number): string => new Date(ms).toISOString().replace("T", " ").slice(0, 19);

function turnLine(t: ChatTurn): string {
  if (t.role !== "studio") {
    const files = t.attachments.length === 0 ? "" : `  [attached: ${t.attachments.join(", ")}]`;
    return `  ${String(t.seq).padStart(3)} ${t.role}: "${t.text ?? ""}"${files}`;
  }
  const bits = [
    t.kind === "refused" ? `refused: ${t.reason ?? "(no reason)"}` : t.kind ?? "(no kind)",
    t.runId, t.topic === undefined ? undefined : `"${t.topic}"`, t.shape,
    t.animate === undefined ? undefined : `animate: ${t.animate}`,
  ].filter((b) => b !== undefined);
  return `  ${String(t.seq).padStart(3)} studio → ${bits.join("  ")}`;
}

export function renderChat(f: ChatFacts): string {
  const c = f.chat;
  const out = [
    `${c.id}${c.deleted ? "  (deleted)" : ""}`, `  "${c.title}"`, `  ${c.link}`,
    `  created ${when(c.createdAt)}  updated ${when(c.updatedAt)}`, "", "turns:",
    ...f.turns.map(turnLine), "",
  ];

  for (const r of f.runs) {
    out.push(`run ${r.runId}  ${r.status}  profile ${r.profile}${r.animate === "" ? "" : `  animate ${r.animate}`}  ` +
      `${r.modelCalls} model calls`);
    for (const s of r.stages) {
      if (s.status === "skipped") { out.push(`  ${s.stage.padEnd(8)} skipped`); continue; }
      out.push(`  ${s.stage.padEnd(8)} [${s.providerId}] ${s.status}  ${s.planned} planned, ${s.produced} made, ` +
        `${s.reused} reused, ${s.failed} failed${s.durationMs === undefined ? "" : `  ${secs(s.durationMs)}`}`);
      for (const e of s.errors) out.push(`      ✖ ${e}`);
      for (const n of s.notes) out.push(`      · ${n}`);
    }
    for (const t of r.failedTools) out.push(`  tool ${t.tool} failed${t.code === undefined ? "" : ` ${t.code}`}: ${t.detail ?? ""}`);
    for (const o of r.outputs) {
      out.push(`  output ${o.path}  ${o.exists ? (o.durationMs === undefined ? "(unreadable)" : secs(o.durationMs)) : "MISSING"}`);
    }
    if (r.status === "no log" || r.stages.length > 0) out.push(`  detail: avs timeline --run ${r.runId}  ·  runs/${r.runId}/run.log`);
    out.push("");
  }

  out.push("problems:");
  out.push(...(f.problems.length === 0 ? ["  none found"] : f.problems.map((p) => `  ✖ ${p}`)));
  out.push("");
  return out.join("\n");
}
