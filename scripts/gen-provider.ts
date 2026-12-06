#!/usr/bin/env bun
/**
 * Scaffolds a provider (AGENTS.md: never hand-create files in src/providers/).
 *
 * Hand-creation silently skips one of the four things a provider needs — the
 * implementation, the registry entry, the test stub, the doc entry — and the one you
 * forget is the one that fails quietly. This emits them together.
 *
 *   bun run gen:provider --stage tts --id mlx/kokoro-v2 [--backend mlx] [--heavy] [--ram 4]
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Glob } from "bun";

/**
 * Stage kinds are read from DISK, not from the registry. Importing the registry would
 * make this generator depend on the barrel being valid — and the barrel is exactly what
 * is stale or broken when you most need to scaffold something.
 */
async function stageKinds(): Promise<string[]> {
  const kinds: string[] = [];
  for await (const file of new Glob("src/stages/*/stage.ts").scan(".")) {
    const kind = file.split("/")[2];
    if (kind !== undefined) kinds.push(kind);
  }
  return kinds.sort();
}

interface Args {
  stage: string; id: string; backend: string; heavy: boolean; ramGB: number;
}

async function parse(argv: string[]): Promise<Args | string> {
  const flags = new Map<string, string>();
  const bools = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a?.startsWith("--") !== true) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) bools.add(a.slice(2));
    else { flags.set(a.slice(2), next); i++; }
  }
  const stage = flags.get("stage");
  const id = flags.get("id");
  if (stage === undefined || id === undefined) {
    return "usage: bun run gen:provider --stage <kind> --id <backend>/<model> [--backend b] [--heavy] [--ram n]";
  }
  if (!/^[a-z0-9]+(?:\/[a-z0-9][a-z0-9.-]*)?$/u.test(id)) {
    return `id '${id}' must look like <backend>/<model>, lowercase (core/provider.ts validates this)`;
  }
  const kinds = await stageKinds();
  if (!kinds.includes(stage)) {
    return `unknown stage '${stage}'. Registered: ${kinds.join(", ")}. Add the stage first with gen:stage.`;
  }
  return {
    stage, id,
    backend: flags.get("backend") ?? id.split("/")[0] ?? "mock",
    heavy: bools.has("heavy"),
    ramGB: Number(flags.get("ram") ?? 0),
  };
}

const fileName = (id: string) => id.replace("/", "-");

function implementation(a: Args): string {
  return `import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import "@stages/${a.stage}/schema.ts";

export default defineProvider<"${a.stage}", Record<never, never>>({
  meta: {
    id: "${a.id}", stage: "${a.stage}", backend: "${a.backend}",
    // ramGB is the Governor's ONLY input. An optimistic number here is how a 16 GB
    // machine ends up thrashing, so measure it rather than guessing.
    ramGB: ${a.ramGB}, heavy: ${String(a.heavy)}, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),

  // run() takes the WHOLE batch and yields PER UNIT (ADR 0004). Yielding as each unit
  // finishes is what makes a kill -9 cost one unit instead of the batch — keep this
  // shape, and do the work inside the loop.
  async *run(units, _params, _ctx) {
    for (const unit of units) {
      yield { unitId: unit.unitId, ok: false, error: "not implemented" };
    }
  },
});
`;
}

function testStub(a: Args): string {
  return `import { describe, expect, test } from "bun:test";
import provider from "@providers/${a.stage}/${fileName(a.id)}.ts";

describe("${a.id}", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("${a.stage}");
    expect(provider.meta.id).toBe("${a.id}");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // TODO: assert this provider's own behaviour — one result per unit, and what it
  // produces. The registry-sync and contract tests cover only the shape.
});
`;
}

async function main(): Promise<number> {
  const args = await parse(process.argv.slice(2));
  if (typeof args === "string") {
    process.stderr.write(`${args}\n`);
    return 2;
  }

  const impl = `src/providers/${args.stage}/${fileName(args.id)}.ts`;
  const spec = `test/providers/${args.stage}-${fileName(args.id)}.test.ts`;
  for (const path of [impl, spec]) {
    if (existsSync(path)) {
      process.stderr.write(`${path} already exists — refusing to overwrite\n`);
      return 1;
    }
  }

  await mkdir(dirname(impl), { recursive: true });
  await mkdir(dirname(spec), { recursive: true });
  await Bun.write(impl, implementation(args));
  await Bun.write(spec, testStub(args));

  for (const script of ["scripts/gen-registry.ts", "scripts/gen-docs.ts", "scripts/gen-diagram.ts"]) {
    const regen = Bun.spawnSync(["bun", "run", script]);
    process.stdout.write(regen.stdout.toString());
  }

  process.stdout.write(
    `\n  ${impl}\n  ${spec}\n  registry regenerated\n\n` +
      `Route it in a profile, then fill in run(). \`bun run check\` fails while the\n` +
      `"not implemented" marker survives, so the scaffold cannot be merged unfinished.\n`,
  );
  return 0;
}

process.exit(await main());
