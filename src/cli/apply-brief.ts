import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hasDevanagari } from "@shared/narration.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { attachedImages, withFixtureImages, withFixtureSeries } from "@cli/fixture-assets.ts";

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

  if (withFixtureSeries(profile.providers, brief.fixtureDir)) notes.push("the characters and the places are the pictures attached to this run");

  // Images attached to this run WIN over the profile's directory. Every profile
  // ships `dir: fixtures/spiderman/images`, so without this an uploaded face
  // loses to a folder of Spider-Man stills.
  if (withFixtureImages(profile.providers, brief.fixtureDir)) {
    notes.push(`using the images attached to this run: ${join(brief.fixtureDir, "images")}`);
    // Attached images are the film, not candidates for it (run_mxkcsqwb matched five
    // rocket photos against a 0.62 floor and generated all ten beats). The router uses
    // every one; it generates only the images asked for beyond them.
    const attached = attachedImages(brief.fixtureDir);
    for (const params of Object.values(profile.providers)) {
      if (params === null || typeof params !== "object" || !("photoProvider" in params)) continue;
      params["useAll"] = true;
      params["generate"] = Math.max(0, brief.images - attached);
    }
  }

  return notes;
}

/**
 * The owner's own narration (ADR 0032): `narration.txt` in the fixture is the script,
 * read verbatim by the fixture provider, so qwen — which writes poor Hindi — writes
 * none of it. The beats stage is untouched: qwen still writes the English pictures.
 * The language: `--language` if given, else Hindi when the narration is Devanagari.
 */
export function applyNarration(profile: Profile, fixtureDir: string, language?: string): string[] {
  if (language !== undefined && !/^[a-z]{2}$/u.test(language)) throw new Error(`--language ${language}: an ISO 639-1 code, e.g. hi`);
  const path = join(fixtureDir, "narration.txt");
  const narration = existsSync(path) ? readFileSync(path, "utf8").trim() : "";
  const lang = language ?? (hasDevanagari(narration) ? "hi" : undefined);
  if (lang !== undefined) profile.language = lang;
  if (narration === "") return [];
  profile.route["script"] = ["fixture"];
  profile.providers["fixture"] = { ...profile.providers["fixture"], fixtureDir, file: "narration.txt" };
  return [`the owner's narration, word for word: ${narration.split("\n").length} lines${lang === undefined ? "" : `, language ${lang}`}`];
}
