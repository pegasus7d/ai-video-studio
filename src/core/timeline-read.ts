import { existsSync, readFileSync } from "node:fs";
import { parseTimeline, type Timeline } from "@core/timeline.ts";

/**
 * The Timeline of a run, from whatever compose recorded.
 *
 * There were three copies of this and they disagreed. The two in `api/` read only
 * `out.timeline`, so a run whose compose wrote a PATH instead looked to the chat like
 * a run with no film — the shape of every "I cannot see this one" bug here.
 *
 * It lives in core because `src/tools/` and `src/api/` and `src/cli/` all need it and
 * none of them may import each other.
 */
export interface ComposeOut {
  readonly timeline?: unknown;
  readonly timelinePath?: string;
}

/**
 * Throws if what was recorded is not a Timeline, deliberately: a half-parsed film
 * flowing on as `undefined` would be read as "this run has no film", which is a
 * different and much more confusing failure than "this artifact is corrupt".
 */
export function timelineFromArtifact(out: ComposeOut | null | undefined): Timeline | undefined {
  if (out == null) return undefined;
  if (out.timeline !== undefined) return parseTimeline(out.timeline);
  if (out.timelinePath !== undefined && existsSync(out.timelinePath)) {
    return parseTimeline(JSON.parse(readFileSync(out.timelinePath, "utf8")));
  }
  return undefined;
}
