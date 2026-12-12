import { resolve } from "node:path";
import { loadRig } from "@shared/character/rig.ts";
import { makeSheet, sheetCommands } from "@shared/character/sheet.ts";
import { parseFlags } from "@cli/flags.ts";

/**
 * `avs character sheet <id> [--dry-run] [--force]` — make a portrait rig's character
 * sheet once (ADR 0026). Heavy: FLUX.2-klein, one image at a time; take the shared
 * heavy lock around it. `--dry-run` prints the mflux commands and loads nothing.
 */
export async function characterCommand(tail: ReadonlyArray<string>): Promise<number> {
  const [verb, id, ...rest] = tail;
  if (verb !== "sheet" || id === undefined) {
    process.stderr.write("usage: avs character sheet <id> [--dry-run] [--force]\n");
    return 2;
  }
  const rig = loadRig(id);
  if (rig.kind !== "portrait") {
    process.stderr.write(`character ${id} is a ${rig.kind} rig; only a portrait rig has a sheet\n`);
    return 2;
  }
  const flags = parseFlags([...rest]);
  const bin = resolve("sidecars/.venv/bin");
  if (flags["dry-run"] !== undefined) {
    for (const c of sheetCommands(rig, bin)) process.stdout.write(`${c.argv.map((a) => JSON.stringify(a)).join(" ")}\n`);
    return 0;
  }
  return makeSheet(rig, bin, flags["force"] !== undefined, (s) => process.stdout.write(`${s}\n`));
}
