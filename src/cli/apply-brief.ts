import { join } from "node:path";
import type { Profile } from "@core/config/profile.schema.ts";
import { withFixtureImages } from "@cli/fixture-assets.ts";

/**
 * What the person asked for, written into the profile.
 *
 * A profile says which model runs where; a brief says what this particular
 * video is. "A twenty second reel with four images about volcanoes" is three
 * separate instructions to three stages, and this is the one place they are
 * turned into provider params.
 *
 * Split out of `index.ts` at the 200-line budget. Returns its notes rather than
 * logging them: the run log does not exist yet when this runs, and a decision
 * that changes what a video looks like must end up IN that log — the manifest
 * records only a params hash, so without the note nothing says which images a
 * run used or why it had four shots.
 */
export interface Brief {
  /** How many images, i.e. how many beats, i.e. how many sentences. */
  readonly images: number;
  readonly fixtureDir: string;
}

export function applyBrief(profile: Profile, brief: Brief): string[] {
  const notes: string[] = [];

  if (brief.images > 0) {
    // A beat is one image. Every beats provider that takes a count gets it...
    for (const params of Object.values(profile.providers)) {
      if (params !== null && typeof params === "object" && "beats" in params) {
        (params as Record<string, unknown>)["beats"] = brief.images;
      }
    }
    profile.providers["ollama/qwen-beats"] = {
      ...profile.providers["ollama/qwen-beats"], beats: brief.images,
    };
    profile.providers["naive"] = { ...profile.providers["naive"], beats: brief.images };

    // ...and so does the script stage, because the count is really a number of
    // SENTENCES. Trimming a long script down is a backstop; asking for the
    // right length is the plan. Without this, a trimmed script left two
    // sentences where four images had been asked for.
    profile.providers["ollama/qwen"] = {
      ...profile.providers["ollama/qwen"], sentences: brief.images,
    };
    notes.push(`${brief.images} images asked for: ${brief.images} sentences, ${brief.images} beats`);
  }

  // Images attached to this run WIN over the profile's directory. Every profile
  // ships `dir: fixtures/spiderman/images`, so without this an uploaded face
  // loses to a folder of Spider-Man stills.
  if (withFixtureImages(profile.providers, brief.fixtureDir)) {
    notes.push(`using the images attached to this run: ${join(brief.fixtureDir, "images")}`);
  }

  return notes;
}
