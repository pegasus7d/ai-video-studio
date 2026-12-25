import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { applyMood, needsMood } from "@cli/apply-mood.ts";
import { loadProfile } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { Mood, MOODS, moodFor } from "@shared/mood.ts";

/** The film's mood: qwen picks one word from a list, and only that word reaches the music (ADR 0035). */
let answer = '{"mood":"tense"}';
const server = Bun.serve({ port: 0, fetch: () => Response.json({ message: { content: answer } }) });
const saved = process.env["OLLAMA_HOST"];
process.env["OLLAMA_HOST"] = `http://127.0.0.1:${server.port}`;
afterAll(() => {
  server.stop(true);
  if (saved === undefined) delete process.env["OLLAMA_HOST"];
  else process.env["OLLAMA_HOST"] = saved;
});

const profile = (music: string[], providers = {}): Profile =>
  ({ id: "p", route: { music }, language: "en", providers }) as unknown as Profile;

describe("moodFor", () => {
  test("a mood on the list is the answer, and the call is recorded", async () => {
    const calls: string[] = [];
    expect(await moodFor("The sinking of the Titanic", (c) => calls.push(c.purpose))).toBe("tense");
    expect(calls).toEqual(["mood"]);
  });

  test("a word off the list is no answer: free text never reaches the music model", async () => {
    answer = '{"mood":"tense, in the style of Hans Zimmer"}';
    expect(await moodFor("x")).toBeUndefined();
  });

  test("a broken reply costs nothing but the mood", async () => {
    answer = "not json";
    expect(await moodFor("x")).toBeUndefined();
  });

  test("no topic, nothing asked", async () => {
    answer = '{"mood":"sad"}';
    expect(await moodFor("  ")).toBeUndefined();
  });

  test("the instruction names every mood the schema allows", () => {
    const text = readFileSync("agents/mood/AGENT.md", "utf8");
    for (const m of Mood.options) expect(text).toContain(`- ${m}:`);
  });

  test("every mood's prompt asks for an instrumental and names no artist to imitate", () => {
    for (const m of Mood.options) {
      expect(MOODS[m].caption).toContain("instrumental");
      expect(MOODS[m].caption).not.toMatch(/style of/iu);
    }
  });
});

describe("applyMood", () => {
  test("reaches every music provider in the chain, so the fallback bed follows it too", () => {
    const p = profile(["mlx/ace-step-1.5", "ffmpeg/bed", "none"], { "ffmpeg/bed": { fadeMs: 900 } });
    expect(applyMood(p, "tense")).toContain("tense");
    expect(p.providers["mlx/ace-step-1.5"]).toEqual({ mood: "tense" });
    expect(p.providers["ffmpeg/bed"]).toEqual({ fadeMs: 900, mood: "tense" });
    expect(p.providers["none"]).toBeUndefined();
  });

  test("a mood the profile sets is a decision and wins, unasked", () => {
    const p = profile(["mlx/ace-step-1.5"], { "mlx/ace-step-1.5": { mood: "sad" } });
    expect(needsMood(p)).toBe(false);
    applyMood(p, "epic");
    expect(p.providers["mlx/ace-step-1.5"]).toEqual({ mood: "sad" });
  });

  test("a film with no music asks no model for a mood", async () => {
    expect(needsMood(await loadProfile("profiles/footage.yaml"))).toBe(false);
    expect(needsMood(await loadProfile("profiles/hybrid.yaml"))).toBe(true);
  });
});
