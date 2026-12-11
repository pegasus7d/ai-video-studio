/**
 * `bun run eval <agent-id>` — measure a pack and record the number against its hash.
 *
 * One entry point for every pack, so "the eval" is a thing a person runs rather than
 * a script they have to know the name of. What it runs differs by kind: a stage
 * agent is checked against its own pack's prohibitions over every call in the
 * manifest; the editor is run through the shipping loop against the frozen corpus.
 */
import { loadPack } from "@core/agent-pack.ts";
import { writeResult } from "@scripts/eval-record.ts";

const id = process.argv[2];
if (id === undefined) {
  process.stderr.write("usage: bun run eval <agent-id>\n");
  process.exit(2);
}

const pack = loadPack("agents", id);
const today = new Date().toISOString().slice(0, 10);

async function run(cmd: string[]): Promise<string> {
  const proc = Bun.spawn(["bun", "run", ...cmd], { stdout: "pipe", stderr: "inherit" });
  const out = await new Response(proc.stdout).text();
  process.stdout.write(out);
  await proc.exited;
  return out;
}

let score: string;
let note: string | undefined;

if (pack.kind === "narrator" || pack.kind === "shot-designer") {
  const out = await run(["scripts/eval-packs.ts"]);
  const m = new RegExp(`^${id}: (\\S+) clean \\((\\d+)%\\)`, "mu").exec(out);
  score = m === null ? "no recorded calls" : `${m[1]} clean (${m[2]}%)`;
  note = "its own pack's prohibitions, over every recorded call; not a judgement of prose";
} else if (id === "editor") {
  const out = await run(["scripts/eval-editor.ts", "scripts/experiments/eval-timeline.json"]);
  const m = /^usable\s+(\S+)\s+\((\d+)%\)/mu.exec(out);
  score = m === null ? "did not complete" : `${m[1]} (${m[2]}%)`;
  note = "the frozen 20-utterance corpus, through the shipping loop";
} else {
  // Honest rather than convenient: inventing a number for a pack nothing measures
  // would make the gate pass and mean nothing.
  process.stderr.write(
    `${id} is a ${pack.kind} with no corpus. Write one, or mark the kind exempt ` +
    "in scripts/agents.ts.\n",
  );
  process.exit(2);
}

writeResult("agents", id, {
  packHash: pack.hash, score, ran: today, ...(note === undefined ? {} : { note }),
});
process.stdout.write(`\nrecorded: ${id} ${score} against pack ${pack.hash.slice(0, 8)}\n`);
