#!/usr/bin/env bun
/**
 * Scaffolds a stage (AGENTS.md: never hand-create files in src/stages/).
 *
 * A stage is four things that must agree: the IO schemas, the module augmentation that
 * puts the kind into StageKinds, the stage itself, and the registry entry. Hand-writing
 * drops one — usually the augmentation, after which `route("<kind>")` silently is not
 * typed. This emits them together.
 *
 *   bun run gen:stage --kind music [--upstream beats,tts] [--pure]
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { Glob } from "bun";

interface Args { kind: string; upstream: string[]; pure: boolean }

async function existingKinds(): Promise<string[]> {
  const kinds: string[] = [];
  for await (const file of new Glob("src/stages/*/schema.ts").scan(".")) {
    const kind = file.split("/")[2];
    if (kind !== undefined) kinds.push(kind);
  }
  return kinds.sort();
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

  const kind = flags.get("kind");
  if (kind === undefined) return "usage: bun run gen:stage --kind <name> [--upstream a,b] [--pure]";
  if (!/^[a-z][a-z0-9]*$/u.test(kind)) {
    return `kind '${kind}' must be lowercase alphanumeric — it becomes a TypeScript key and a profile key`;
  }

  const known = await existingKinds();
  if (known.includes(kind)) return `stage '${kind}' already exists`;

  const upstream = (flags.get("upstream") ?? "").split(",").map((u) => u.trim()).filter(Boolean);
  for (const u of upstream) {
    if (!known.includes(u)) return `unknown upstream '${u}'. Existing stages: ${known.join(", ")}`;
  }
  return { kind, upstream, pure: bools.has("pure") };
}

const title = (s: string) => (s[0]?.toUpperCase() ?? "") + s.slice(1);

function schema(a: Args): string {
  return `import { z } from "zod";

export const ${title(a.kind)}In = z.strictObject({
  // TODO: what one unit of ${a.kind} work needs. Everything here is hashed into the
  // unit's inputHash, so include what changes the output and nothing else.
  placeholder: z.string().min(1),
});

export const ${title(a.kind)}Out = z.strictObject({
  // TODO: what one unit produces. Record what actually happened, not what was asked
  // for (docs/07-conventions.md).
  placeholder: z.string().min(1),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    ${a.kind}: { in: z.infer<typeof ${title(a.kind)}In>; out: z.infer<typeof ${title(a.kind)}Out> };
  }
}
`;
}

function stage(a: Args): string {
  const ups = a.upstream.map((u) => `"${u}"`).join(", ");
  const pureBits = a.pure
    ? `  pure: true,\n`
    : "";
  const runBits = a.pure
    ? `
  // A pure stage has no provider and supplies run() itself (ADR 0005).
  async *run(units, _ctx) {
    for (const u of units) {
      yield { unitId: u.unitId, ok: false, error: "not implemented" };
    }
  },
`
    : "";
  return `import { defineStage, unit } from "@core/stage.ts";
import { ${title(a.kind)}In, ${title(a.kind)}Out } from "@stages/${a.kind}/schema.ts";

export default defineStage<"${a.kind}">({
  kind: "${a.kind}",
${pureBits}  // Stages reach each other through the manifest, never by import.
  upstream: [${ups}],
  io: { in: ${title(a.kind)}In, out: ${title(a.kind)}Out },

  // plan() must be DETERMINISTIC: the same upstream has to yield the same unitIds, or
  // resume cannot match them to what it already has.
  async plan(upstream, ctx) {
    void upstream;
    return [unit("${a.kind}-0000", { placeholder: "not implemented" }, ctx.seed)];
  },
${runBits}});
`;
}

function spec(a: Args): string {
  return `import { describe, expect, test } from "bun:test";
import stage from "@stages/${a.kind}/stage.ts";

describe("${a.kind} stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("${a.kind}");
    expect(stage.upstream).toEqual([${a.upstream.map((u) => `"${u}"`).join(", ")}]);
  });

  // TODO: plan() from real upstream artifacts, and assert the unitIds are stable —
  // resume matches units by id, so a wobbling split silently reruns everything.
});
`;
}

async function main(): Promise<number> {
  const args = await parse(process.argv.slice(2));
  if (typeof args === "string") {
    process.stderr.write(`${args}\n`);
    return 2;
  }

  const files: [string, string][] = [
    [`src/stages/${args.kind}/schema.ts`, schema(args)],
    [`src/stages/${args.kind}/stage.ts`, stage(args)],
    [`test/stages/${args.kind}.test.ts`, spec(args)],
  ];
  for (const [path] of files) {
    if (existsSync(path)) {
      process.stderr.write(`${path} already exists — refusing to overwrite\n`);
      return 1;
    }
  }
  for (const [path, body] of files) {
    await mkdir(path.split("/").slice(0, -1).join("/"), { recursive: true });
    await Bun.write(path, body);
  }

  for (const script of ["scripts/gen-registry.ts", "scripts/gen-docs.ts", "scripts/gen-diagram.ts"]) {
    const regen = Bun.spawnSync(["bun", "run", script]);
    process.stdout.write(regen.stdout.toString());
  }

  // stage-kinds.test.ts pins the exact set of kinds at COMPILE time, which is what
  // catches a missing module augmentation. A new stage has to be added to it, and
  // leaving that to the author means a tsc error with no hint about the cause.
  const specPath = "test/core/stage-kinds.test.ts";
  const current = await Bun.file(specPath).text();
  const updated = current
    .replace(/(type Expected =\n(?:[^;]*?))"upscale";/su, `$1"upscale" | "${args.kind}";`)
    .replace(/(import "@stages\/upscale\/schema.ts";)/u,
      `$1\nimport "@stages/${args.kind}/schema.ts";`);
  if (updated !== current) {
    await Bun.write(specPath, updated);
    process.stdout.write(`  ${specPath} (kind added to the compile-time assertion)\n`);
  } else {
    process.stdout.write(`  NOTE: add "${args.kind}" to Expected in ${specPath} by hand\n`);
  }
  for (const [path] of files) process.stdout.write(`  ${path}\n`);
  process.stdout.write(
    args.pure
      ? `\nPure stage: no provider needed, but it must still appear in a profile's route\n` +
        `to run. Fill in plan() and run().\n`
      : `\nNext: bun run gen:provider --stage ${args.kind} --id <backend>/<model>\n` +
        `then add "${args.kind}: [<id>]" to a profile's route.\n`,
  );
  return 0;
}

process.exit(await main());
