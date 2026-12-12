import { AnimateLevel } from "@core/config/profile.schema.ts";

/**
 * `--animate off|hero|all` (ADR 0027), or a level recorded on a run being replayed.
 * Absent or "" (a run from before the column) means the profile's own.
 */
export function animateFlag(value: string | undefined):
  { ok: true; level?: AnimateLevel } | { ok: false; error: string } {
  if (value === undefined || value === "") return { ok: true };
  const parsed = AnimateLevel.safeParse(value);
  return parsed.success ? { ok: true, level: parsed.data } : { ok: false, error: `--animate takes off, hero or all, not '${value}'` };
}
