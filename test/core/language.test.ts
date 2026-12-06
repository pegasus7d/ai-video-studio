import { describe, expect, test } from "bun:test";
import { Profile } from "@core/config/profile.schema.ts";
import { languageInstruction } from "@shared/voices.ts";
import { makeContext } from "@pipeline/context.ts";
import type { Db } from "@core/db/client.ts";

/**
 * Language belongs to the RUN, not to one provider.
 *
 * Whisper transcribing in Chinese was the symptom, and pinning it on the stt provider
 * was the patch. But three stages have to agree — the script is written in a language,
 * Kokoro speaks one, Whisper transcribes one — and three independent settings is how
 * they come apart. A run says it once.
 */
const profile = (over: Record<string, unknown> = {}) =>
  Profile.parse({ id: "t", route: { script: ["fixture"] }, ...over });

describe("profile.language", () => {
  test("defaults to English, so nothing has to say it", () => {
    expect(profile().language).toBe("en");
  });

  test("is an ISO 639-1 code, not a name", () => {
    expect(profile({ language: "fr" }).language).toBe("fr");
    expect(() => profile({ language: "French" })).toThrow();
  });
});

describe("the run context carries it", () => {
  const ctx = (language?: string) => makeContext(
    {
      db: {} as Db,
      profile: profile(language === undefined ? {} : { language }),
      runId: "r", projectId: "p",
      format: { id: "f", canvas: { width: 16, height: 16, fps: 1 }, container: "mp4" },
      workDir: "/tmp/x", artifactsDir: "/tmp/x", seed: 0, topic: "t", targetMinutes: 1,
    },
    { stage: () => "stt", provider: () => "p", note: () => {} },
  );

  test("a provider can read the run's language without a params block", () => {
    expect(ctx("de").request.language).toBe("de");
  });

  test("English by default, so existing profiles keep working untouched", () => {
    expect(ctx().request.language).toBe("en");
  });
});

describe("the script is written in the run's language", () => {
  test("English adds no instruction — the models default there anyway", () => {
    expect(languageInstruction("en")).toBe("");
  });

  test("another language says so, by name rather than code", () => {
    // "Write in fr" is not an instruction a model follows reliably.
    const i = languageInstruction("fr").toLowerCase();
    expect(i).toContain("french");
  });

  test("an unknown code still produces something usable, not a crash", () => {
    expect(() => languageInstruction("xx")).not.toThrow();
  });
});
