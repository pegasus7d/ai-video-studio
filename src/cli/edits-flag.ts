import { readFile } from "node:fs/promises";
import { Edits } from "@core/edits.ts";

/**
 * `--edits <path>`, for `run` and `redo` alike. Read and validated BEFORE anything
 * expensive starts: a malformed file should cost a message, not a render that fails at
 * the compose stage. No flag is no edits.
 */
export async function editsFlag(path: string | undefined): Promise<{ ok: true; edits: Edits } | { ok: false; error: string }> {
  if (path === undefined) return { ok: true, edits: Edits.parse({}) };
  const raw = await readFile(path, "utf8").catch(() => undefined);
  if (raw === undefined) return { ok: false, error: `cannot read edits file: ${path}` };
  const parsed = Edits.safeParse(JSON.parse(raw) as unknown);
  return parsed.success ? { ok: true, edits: parsed.data } : { ok: false, error: `invalid edits in ${path}: ${parsed.error.issues[0]?.message}` };
}
