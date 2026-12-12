import type { Profile } from "@core/config/profile.schema.ts";
import { Direction, directionPrompt } from "@core/direction.ts";

/**
 * Put the film's period in front of the style every image is drawn with.
 *
 * It has to be a PARAMETER. Derived inside a provider it would never reach
 * `paramsHash`, so two runs of the same topic could draw different centuries and the
 * manifest would call them the same artifact. Here it hashes like anything else:
 * change the era and the old era's images are correctly stale.
 *
 * Returns a note for the run log, or nothing when there was no period to add — a
 * line saying "no era" on every modern film would be noise.
 */
export function applyEra(profile: Profile, era: string): string | undefined {
  const trimmed = era.trim();
  if (trimmed === "") return undefined;

  const base = Direction.parse({}).look.prompt;
  let changed = 0;

  // The shot designer's period rule is sent only when this is set: it used to go to
  // rocket and sky films too. Set whatever the style — the period is a fact, not a look.
  // By id, as `applyBrief` sets `beats`: a profile lists only the params it changes.
  profile.providers["ollama/qwen-beats"] = { ...profile.providers["ollama/qwen-beats"], era: trimmed };

  for (const params of Object.values(profile.providers)) {
    if (params === null || typeof params !== "object" || !("style" in params)) continue;
    // Only the untouched default is rewritten. An explicit style is a DECISION, and
    // prefixing a derived era onto it would override a person with a guess.
    if (params["style"] !== base) continue;
    params["style"] = directionPrompt(Direction.parse({ look: { era: trimmed } }));
    changed += 1;
  }

  return changed === 0 ? `era: ${trimmed} — the shot designer draws every shot in it`
    : `era: ${trimmed} — leads the style of every image`;
}
