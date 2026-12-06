import type { Profile } from "@core/config/profile.schema.ts";

/**
 * `--set providers.<id>.<key>=<value>` — change one provider setting for one run.
 *
 * This is the iteration loop AGENTS.md and CLAUDE.md both point at: a 40-minute render
 * to test a one-line prompt change is waste. Because the setting is hashed into
 * `paramsHash`, changing it invalidates exactly the units that depend on it and nothing
 * else — so the re-run costs that stage and no more.
 */
export function applyOverrides(profile: Profile, sets: ReadonlyArray<string>): Profile {
  const providers: Record<string, Record<string, unknown>> = Object.fromEntries(
    Object.entries(profile.providers).map(([id, block]) => [id, { ...block }]),
  );

  for (const raw of sets) {
    const eq = raw.indexOf("=");
    if (eq === -1) throw new Error(`--set needs key=value, got "${raw}"`);
    const path = raw.slice(0, eq);
    const value = raw.slice(eq + 1);

    // providers.<providerId>.<key> — the provider id itself contains a '/', not a '.',
    // so splitting on '.' is safe, but the key may be the only part after it.
    const parts = path.split(".");
    if (parts[0] !== "providers" || parts.length < 3) {
      throw new Error(
        `--set path must be providers.<providerId>.<key>, got "${path}"`,
      );
    }
    const providerId = parts.slice(1, -1).join(".");
    const key = parts[parts.length - 1];
    if (key === undefined) throw new Error(`--set path has no key: "${path}"`);

    providers[providerId] = { ...(providers[providerId] ?? {}), [key]: coerce(value) };
  }

  return { ...profile, providers };
}

/** YAML would have given numbers and booleans; a command line gives strings. */
function coerce(value: string): unknown {
  if (value === "true") return true;
  if (value === "false") return false;
  if (value !== "" && !Number.isNaN(Number(value))) return Number(value);
  return value;
}
