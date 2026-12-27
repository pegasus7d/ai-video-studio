import { paramsFor, routeFor } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { paintedMinutes, spoken } from "@shared/painted-intent.ts";

/** An open Colab T4 (docs/08-running.md). */
export const UNITS_AN_HOUR = 1.32;
/** Owner, 2026-12-27: ask before a run that costs more than this. */
export const ASK_ABOVE_UNITS = 3;

export interface Estimate {
  /** Minutes of a Colab GPU. Work on this machine is not counted: it costs time, not units. */
  readonly minutes: number;
  readonly units: number;
  readonly ask: boolean;
  readonly says: string;
}

/**
 * What a recipe will spend on Colab for a film this long (ADR 0045, decision 8).
 *
 * ponytail: one tool costs units today, `sdcpp/minimax-h3`, so this reads its settings and
 * its measured times (`painted-intent.ts`). When a second paid tool is routed, move the
 * figure onto the provider and sum over the nodes.
 */
export function estimateOf(recipe: Profile, filmMinutes: number): Estimate {
  const h3 = routeFor(recipe, "video") === "sdcpp/minimax-h3" ? paramsFor(recipe, "sdcpp/minimax-h3") : undefined;
  const minutes = h3 === undefined ? 0 : paintedMinutes({
    minutes: filmMinutes, takes: Number(h3["takes"] ?? 2), full: (h3["quality"] ?? "final") === "final",
  });
  const units = minutes / 60 * UNITS_AN_HOUR;
  return {
    minutes, units, ask: units > ASK_ABOVE_UNITS,
    says: units === 0 ? "no Colab units: it all runs on this machine" : `about ${units.toFixed(1)} units, ${spoken(minutes)} on a Colab T4`,
  };
}
