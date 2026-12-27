import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadPack } from "@core/agent-pack.ts";
import { staleness } from "@scripts/eval-record.ts";
import { allTools } from "@core/tool-registry.ts";
import { blockIds } from "@core/block.ts";
import { FilmRule } from "@shared/film-check/rules.ts";

/**
 * The most a pack's system instruction, references included, may weigh.
 *
 * The 7B silently drops the FRONT of a prompt past its window, and the front is where
 * the rules are (`docs/experiments.md`, "Does a long prompt reach the model whole?").
 * 12 kB is about 3k tokens: under the 2.9k-token prompt measured whole with no
 * `num_ctx` at all, and a quarter of the 16k window every call now states, leaving the
 * rest for the catalogue, the findings and the turn.
 */
export const PACK_BYTES = 12_000;

/** `snake_case` in backticks is a tool or a film rule; `blocks/<id>` is a block. Anything else named so is a promise nothing keeps. */
function namesThatDoNotExist(text: string): string[] {
  const known = new Set<string>([...allTools().map((t) => t.meta.name), ...FilmRule.options]);
  const blocks = new Set(blockIds());
  const missing = [...text.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/gu)].map((m) => m[1] as string).filter((n) => !known.has(n));
  const noBlock = [...text.matchAll(/`blocks\/([a-z0-9-]+)`/gu)].map((m) => m[1] as string).filter((b) => !blocks.has(b))
    .map((b) => `blocks/${b}`);
  return [...new Set([...missing, ...noBlock])];
}

const STAGE_KINDS = new Set(["narrator", "shot-designer"]);

/**
 * Which packs must carry a number, and why those.
 *
 * A STAGE agent, because its pack hash reaches `artifactId`: changing its
 * instruction invalidates every artifact the old wording produced, and that is a
 * change with consequences and no number beside it.
 *
 * A director a PROFILE drives, because the local loop runs it against real work.
 * The signal is the profile rather than the kind — `agents/director` is read by a
 * host agent and has no local corpus, and demanding a number for it would mean
 * inventing one, which makes a gate pass and means nothing.
 */
function mustBeMeasured(id: string, kind: string): boolean {
  if (STAGE_KINDS.has(kind)) return true;
  if (!existsSync("profiles")) return false;
  return readdirSync("profiles")
    .filter((f) => f.endsWith(".yaml"))
    .some((f) => new RegExp(`^director:\\s*${id}\\s*$`, "mu")
      .test(readFileSync(join("profiles", f), "utf8")));
}

/**
 * The gate for instructions, now that they are source code.
 *
 * Every rule here catches something that otherwise fails silently or fails late.
 * A pack that does not parse takes a render down fifteen minutes in. A turn
 * variable in a system instruction makes two runs incomparable, and nothing says
 * so. And the first pack ever written in this repo did not load because an
 * unquoted YAML description containing a comma became a second key — a mistake
 * whose error message named the prose rather than the comma.
 */
const SLOT = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

const used = (text: string): Set<string> =>
  new Set([...text.matchAll(SLOT)].map((m) => m[1] as string));

export function checkAgents(root = "agents"): string[] {
  if (!existsSync(root)) return [];
  const problems: string[] = [];

  for (const id of readdirSync(root).sort()) {
    const dir = join(root, id);
    if (!statSync(dir).isDirectory()) continue;

    if (!existsSync(join(dir, "AGENT.md"))) {
      problems.push(`${id}: no AGENT.md. A folder in agents/ is a pack or it is nothing.`);
      continue;
    }

    let pack;
    try {
      pack = loadPack(root, id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // The comma trap: YAML reads `description: a, b` inside { } as two keys, and
      // the resulting error names the prose. Say what to do instead.
      const hint = message.includes("nrecognized key")
        ? " — a description containing a comma must be quoted: " +
          'description: "a, b". Unquoted, YAML reads the comma as another key.'
        : "";
      problems.push(`${id}: ${message}${hint}`);
      continue;
    }

    // An instruction that changed since its last measurement is the shape of change
    // that looks finished and is not — especially for a stage agent, whose pack hash
    // reaches `artifactId` and so silently invalidates everything the old wording
    // produced. A director read only by a host has no local corpus and is exempt.
    const stale = staleness(root, id, pack.hash, { expected: mustBeMeasured(id, pack.kind), model: pack.model.id });
    if (stale !== undefined) problems.push(stale);

    const bytes = Buffer.byteLength(pack.template.system);
    if (bytes > PACK_BYTES) {
      problems.push(`${id}: its instruction is ${bytes} bytes, ${bytes - PACK_BYTES} over its budget of ${PACK_BYTES}. ` +
        "A 7B drops the top of an over-long prompt without a word, and the top is the rules.");
    }
    for (const name of namesThatDoNotExist(`${pack.template.system}\n${pack.template.user}`)) {
      problems.push(`${id}: names \`${name}\`, which does not exist — a model told to use it can only fail.`);
    }

    const declared = new Set(Object.keys(pack.template.variables));
    const inSystem = used(pack.template.system);
    const inUser = used(pack.template.user);

    for (const name of inSystem) {
      if (pack.template.variables[name]?.scope === "turn") {
        problems.push(
          `${id}: {{${name}}} is turn-scoped and appears in # System. An instruction ` +
            "carrying this turn's data cannot be compared between two runs, which is " +
            "the only question worth asking of a prompt.",
        );
      }
    }

    for (const name of [...inSystem, ...inUser]) {
      if (!declared.has(name)) {
        problems.push(`${id}: {{${name}}} is used but not declared under variables.`);
      }
    }

    for (const name of declared) {
      if (!inSystem.has(name) && !inUser.has(name)) {
        problems.push(
          `${id}: variable "${name}" is declared and never used — a promise nothing keeps.`,
        );
      }
    }
  }

  return problems;
}

/** Reads a pack's raw text, for callers that want the bytes rather than the shape. */
export function packText(root: string, id: string): string {
  return readFileSync(join(root, id, "AGENT.md"), "utf8");
}
