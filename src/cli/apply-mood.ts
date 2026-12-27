import type { Profile } from "@core/config/profile.schema.ts";
import type { Mood } from "@shared/mood.ts";

const chain = (profile: Profile): string[] => (profile.route["music"] ?? []).filter((id) => id !== "none");
const isSet = (profile: Profile, id: string): boolean => profile.providers[id]?.["mood"] !== undefined;

/** Asked only when there is music for a story and the profile has not already said what it feels like. Clips have no story to read: the person says. */
export const needsMood = (profile: Profile): boolean => {
  const first = profile.route["music"]?.[0] ?? "none";
  return first !== "none" && profile.route["script"]?.[0] !== "none" && !isSet(profile, first);
};

/** The mood as a PARAMETER of every music provider in the chain, for the reason `applyEra` gives: it must be hashed. */
export function applyMood(profile: Profile, mood: Mood): string {
  for (const id of chain(profile)) {
    if (!isSet(profile, id)) profile.providers[id] = { ...profile.providers[id], mood };
  }
  return `mood: ${mood} — the music follows it`;
}
