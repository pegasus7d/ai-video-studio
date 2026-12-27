import { describe, expect, test } from "bun:test";
import { Profile } from "@core/config/profile.schema.ts";
import { checkAvailable, requiredWeights } from "@cli/doctor.ts";

const profile = (route: Record<string, string[]>, providers: Record<string, Record<string, unknown>> = {}) =>
  Profile.parse({ id: "t", route, providers });

describe("requiredWeights", () => {
  test("collects the repos the routed providers declare", () => {
    expect(requiredWeights(profile({
      tts: ["mlx/kokoro"], stt: ["mlx/whisper-small"], image: ["mlx/flux2-klein"],
    }))).toEqual([
      "mflux-community/flux2-klein-4b-mflux-q4",
      "mlx-community/whisper-large-v3-turbo", // times Hindi captions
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

describe("checkAvailable", () => {
  test("names a routed provider that cannot run and why — a missing painter script", async () => {
    const before = process.env["AVS_H3"];
    process.env["AVS_H3"] = "/nonexistent/h3.sh";
    try {
      const found = await checkAvailable(profile({ video: ["sdcpp/minimax-h3", "none"], tts: ["mock/tts"] }));
      expect(found).toHaveLength(1);
      // A chain ending in none ships without it, so a warning rather than a failure.
      expect(found[0]).toMatchObject({ name: "video sdcpp/minimax-h3", level: "warn" });
      expect(found[0]?.detail).toContain("/nonexistent/h3.sh");
    } finally {
      if (before === undefined) delete process.env["AVS_H3"];
      else process.env["AVS_H3"] = before;
    }
  });

  test("a chain without none fails, since the run would stop there", async () => {
    const before = process.env["AVS_H3"];
    process.env["AVS_H3"] = "/nonexistent/h3.sh";
    try {
      const [f] = await checkAvailable(profile({ video: ["sdcpp/minimax-h3"] }));
      expect(f?.level).toBe("fail");
    } finally {
      if (before === undefined) delete process.env["AVS_H3"];
      else process.env["AVS_H3"] = before;
    }
  });

  test("says nothing about providers that can run", async () => {
    expect(await checkAvailable(profile({ tts: ["mock/tts"], video: ["none"] }))).toEqual([]);
  });

  test("animate off: video is not checked, since no shot will ask for it", async () => {
    const before = process.env["AVS_H3"];
    process.env["AVS_H3"] = "/nonexistent/h3.sh";
    try {
      const off = Profile.parse({ id: "t", route: { video: ["sdcpp/minimax-h3", "none"] }, animate: "off" });
      expect(await checkAvailable(off)).toEqual([]);
    } finally {
      if (before === undefined) delete process.env["AVS_H3"];
      else process.env["AVS_H3"] = before;
    }
  });
});
