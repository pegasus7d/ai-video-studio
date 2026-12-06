import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { Format, Profile } from "@core/config/profile.schema.ts";

export async function loadProfile(path: string): Promise<Profile> {
  return Profile.parse(parse(await readFile(path, "utf8")));
}

export async function loadFormat(path: string): Promise<Format> {
  return Format.parse(parse(await readFile(path, "utf8")));
}

/** First entry wins in Phase 0 — no fallback chains yet (06-build-order). */
export function routeFor(profile: Profile, stage: string): string | undefined {
  return profile.route[stage]?.[0];
}

export function paramsFor(profile: Profile, providerId: string): Record<string, unknown> {
  return profile.providers[providerId] ?? {};
}
