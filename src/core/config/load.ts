import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { Format, Profile } from "@core/config/profile.schema.ts";

export async function loadProfile(path: string): Promise<Profile> {
  return Profile.parse(parse(await readFile(path, "utf8")));
}

export async function loadFormat(path: string): Promise<Format> {
  return Format.parse(parse(await readFile(path, "utf8")));
}

/** The ordered provider chain for a stage. `none` is a legal terminal (ADR 0014). */
export function chainFor(profile: Profile, stage: string): ReadonlyArray<string> {
  return profile.route[stage] ?? [];
}

/** First entry, for callers that do not care about fallback. */
export function routeFor(profile: Profile, stage: string): string | undefined {
  return chainFor(profile, stage)[0];
}

export function paramsFor(profile: Profile, providerId: string): Record<string, unknown> {
  return profile.providers[providerId] ?? {};
}
