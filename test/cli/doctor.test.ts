import { describe, expect, test } from "bun:test";
import { Profile } from "@core/config/profile.schema.ts";
import { requiredWeights } from "@cli/doctor.ts";

const profile = (route: Record<string, string[]>, providers: Record<string, Record<string, unknown>> = {}) =>
  Profile.parse({ id: "t", route, providers });

describe("requiredWeights", () => {
  test("collects the repos the routed providers declare", () => {
    expect(requiredWeights(profile({
      tts: ["mlx/kokoro"], stt: ["mlx/whisper-small"], image: ["mlx/flux2-klein"],
    }))).toEqual([
      "mflux-community/flux2-klein-4b-mflux-q4",
      "mlx-community/whisper-small-mlx",
      "prince-canuma/Kokoro-82M",
    ]);
  });

  test("honours a params override rather than reporting the default", () => {
    expect(requiredWeights(profile(
      { tts: ["mlx/kokoro"] },
      { "mlx/kokoro": { model: "someone/Kokoro-fork" } },
    ))).toEqual(["someone/Kokoro-fork"]);
  });

  test("ignores providers that need no weights — the mock chain downloads nothing", () => {
    expect(requiredWeights(profile({
      script: ["fixture"], beats: ["naive"], tts: ["mock/tts"],
      stt: ["mock/stt"], image: ["mock/image"], render: ["mock/render"],
    }))).toEqual([]);
  });

  test("ignores a stage routed to none", () => {
    expect(requiredWeights(profile({ video: ["none"], tts: ["mock/tts"] }))).toEqual([]);
  });

  test("deduplicates a repo two providers share", () => {
    const repos = requiredWeights(profile({ tts: ["mlx/kokoro"], stt: ["mlx/whisper-small"] }));
    expect(new Set(repos).size).toBe(repos.length);
  });
});
