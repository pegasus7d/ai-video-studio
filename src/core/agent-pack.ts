import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { BRAIN_MODEL } from "@core/brain-model.ts";
import { hashBytes } from "@core/hash.ts";
import { PromptTemplate, VariableSpec } from "@core/prompt.ts";

/**
 * An agent's instruction, as a file a person can read, review and diff.
 *
 * It lives in markdown rather than a TypeScript string literal for the reason
 * profiles and formats are YAML: behaviour that needs iterating should not require
 * editing `src/`. And because the instruction IS the behaviour — the same model on
 * the same twenty sentences scored 30%, 15% and 85% across three wordings — a
 * change to one of these files is as consequential as a change to a provider, and
 * must be as visible. `hash` is how it reaches `artifactId`.
 *
 * The format is the one both reference repos converged on: front matter saying
 * what this is and what it needs, then the prose, with long detail in `references/`
 * files that are concatenated in at load time so the model sees one document.
 */
export const AgentModel = z.strictObject({
  /** The brain, unless the pack needs another: the picture judge needs eyes. */
  id: z.string().min(1).default(BRAIN_MODEL),
  ramGB: z.number().nonnegative().default(0),
  heavy: z.boolean().default(false),
  temperature: z.number().min(0).max(2).default(0.2),
});

export const AgentPackFront = z.strictObject({
  id: z.string().min(1),
  kind: z.string().min(1),
  description: z.string().min(1),
  model: AgentModel,
  variables: z.record(z.string(), VariableSpec),
  references: z.array(z.string()).default([]),
  /**
   * `scope → references` the loop adds for that scope only (plan 07 §4.5, [OM §C.2]).
   * Data the loop applies, not advice the model follows: a 7B loses the top of a
   * prompt past its window, so a turn about fixing a film does not carry rendering.
   */
  scopes: z.record(z.string(), z.array(z.string())).default({}),
  rules: z.array(z.string()).default([]),
  /**
   * Named prose the provider may select between, by a decision it makes in code.
   *
   * A template has no conditionals on purpose — a template with logic is code that
   * nothing tests. But some instructions genuinely have a switch in them: the shot
   * designer's no-faces rule is in or out depending on whether the run supplies its
   * own portraits. The TEXT belongs in the pack, where it is reviewed and hashed;
   * the CHOICE belongs in TypeScript, where a test can reach it. A snippet is that
   * seam.
   */
  snippets: z.record(z.string(), z.string()).default({}),
});

export interface AgentPack {
  readonly id: string;
  readonly kind: string;
  readonly description: string;
  readonly model: z.infer<typeof AgentModel>;
  readonly template: PromptTemplate;
  /** Named prose the provider selects between; see `snippets` in the front matter. */
  readonly snippets: Readonly<Record<string, string>>;
  /**
   * How a HOST agent calls: the command line, the loop, the JSON.
   *
   * Present only on a director pack. A local caller never sees it — it is handed a
   * tool name from an enum and has no shell — so putting this in the system half
   * would teach a 7B about a command line it cannot run.
   */
  readonly host?: string;
  /** Of every byte that shapes the call — AGENT.md and each reference. */
  readonly hash: string;
}

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/u;

function section(body: string, heading: string): string | undefined {
  // Headings are `# System` and `# User`, so a `## ` inside a half stays part of it.
  const at = body.search(new RegExp(`^# ${heading}\\s*$`, "mu"));
  if (at === -1) return undefined;
  const after = body.slice(at).replace(/^# \w+\s*\n/u, "");
  const next = after.search(/^# \w+\s*$/mu);
  return (next === -1 ? after : after.slice(0, next)).trim();
}

export function parsePack(text: string, folder: string): AgentPack {
  const m = FRONT.exec(text);
  if (m === null) throw new Error(`agent pack ${folder}: no YAML front matter`);
  const front = AgentPackFront.parse(parse(m[1] as string));
  if (front.id !== folder) {
    throw new Error(
      `agent pack ${folder}: declares id "${front.id}". The folder name is the id, ` +
        "so two packs cannot claim one name.",
    );
  }

  const body = m[2] as string;
  const system = section(body, "System");
  const user = section(body, "User");
  // A prompt is two things. A pack with one half would send the other as both, or
  // nothing, and neither failure announces itself.
  if (system === undefined || system === "") throw new Error(`agent pack ${folder}: no "# System" half`);
  if (user === undefined || user === "") throw new Error(`agent pack ${folder}: no "# User" half`);

  const host = section(body, "Host");
  if (host !== undefined && front.kind !== "director") {
    throw new Error(
      `agent pack ${folder}: has a "# Host" half but is kind "${front.kind}". ` +
        "Only a director is read by a host agent; a stage agent is called by a provider.",
    );
  }

  return {
    id: front.id, kind: front.kind, description: front.description, model: front.model,
    snippets: front.snippets, ...(host === undefined ? {} : { host }),
    template: PromptTemplate.parse({ system, user, variables: front.variables }),
    hash: hashBytes(text),
  };
}

/**
 * Read a pack folder, concatenating its references into the system instruction.
 *
 * The hash covers the references too: editing the voice file must invalidate the
 * artifacts written under the old voice, or a run reuses work produced by an
 * instruction that no longer exists — the bug this repo already shipped once with
 * `meta.version`.
 */
export function loadPack(root: string, id: string, scope?: string): AgentPack {
  const dir = join(root, id);
  const agentFile = join(dir, "AGENT.md");
  if (!existsSync(agentFile)) throw new Error(`agent pack ${id}: no AGENT.md at ${dir}`);
  const text = readFileSync(agentFile, "utf8");
  const base = parsePack(text, id);
  const front = AgentPackFront.parse(parse((FRONT.exec(text) as RegExpExecArray)[1] as string));

  if (scope !== undefined && front.scopes[scope] === undefined) {
    throw new Error(`agent pack ${id}: no scope "${scope}" (has: ${Object.keys(front.scopes).join(", ") || "none"})`);
  }
  // Every scoped file must exist whichever scope loads, so a missing one fails at
  // agents:check rather than on the first turn that happens to need it.
  for (const name of Object.values(front.scopes).flat()) {
    if (!existsSync(join(dir, "references", name))) {
      throw new Error(`agent pack ${id}: references/${name} is named in scopes but is not there`);
    }
  }
  const references = [...front.references, ...(scope === undefined ? [] : front.scopes[scope] ?? [])];

  const parts: string[] = [base.template.system];
  const seen: string[] = [text];
  for (const [kind, names] of [["references", references], ["rules", front.rules]] as const) {
    for (const name of names) {
      const path = join(dir, kind, name);
      if (!existsSync(path)) {
        throw new Error(`agent pack ${id}: ${kind}/${name} is named in the front matter but is not there`);
      }
      const body = readFileSync(path, "utf8");
      seen.push(body);
      parts.push(`## ${name.replace(/\.md$/u, "")}\n\n${body.trim()}`);
    }
  }

  return {
    ...base,
    template: { ...base.template, system: parts.join("\n\n") },
    hash: hashBytes(seen.join("\u0000")),
  };
}
