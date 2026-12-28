import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { silentWav } from "@shared/wav.ts";
import provider from "@providers/tts/takes-best.ts";

const dir = mkdtempSync(join(tmpdir(), "takes-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A voice whose takes are told apart by their number, and a whisper that hears what the test says of each. */
async function best(o: { lengths: number[]; heard: string[]; text?: string; keys?: string[]; params?: object }) {
  const asked: Array<{ text: string; take: number }> = [], notes: string[] = [], listened: string[] = [];
  const voice = {
    meta: { id: "mock/voice", stage: "tts" }, params: { parse: () => ({}) }, isAvailable: async () => ({ ok: true }),
    async *run(units: Array<{ unitId: string; input: { text: string; take?: number } }>) {
      for (const u of units) {
        const take = u.input.take ?? 1; asked.push({ text: u.input.text, take });
        const audioPath = join(dir, `${crypto.randomUUID()}-t${take}.wav`), durationMs = o.lengths[take - 1]!;
        writeFileSync(audioPath, silentWav({ durationMs, sampleRate: 24_000, channels: 1 }));
        yield { unitId: u.unitId, ok: true, paths: [audioPath], out: { audioPath, durationMs, sampleRate: 24_000, voice: "Asha" } };
      }
    },
  };
  const whisper = {
    meta: { id: "mock/ear", stage: "stt" }, params: { parse: () => ({}) }, isAvailable: async () => ({ ok: true }),
    async *run(units: Array<{ unitId: string; input: { audioPath: string } }>) {
      for (const u of units) { listened.push(u.input.audioPath); const take = Number(/t(\d)$/u.exec(u.unitId)![1]); yield { unitId: u.unitId, ok: true, paths: [], out: { words: o.heard[take - 1]!.split(" ").map((word, i) => ({ word, startMs: i * 100, endMs: i * 100 + 90 })) } }; }
    },
  };
  const ctx = {
    workDir: dir, artifactsDir: dir, request: { fixtureDir: "", language: "hi" }, report: (_: string, m: string) => notes.push(m), paramsFor: () => ({}),
    artifactPath: (s: string, u: string, h: string, e: string) => join(dir, `${s}-${u}-${h}-${crypto.randomUUID()}.${e}`),
    providersFor: (s: string) => (s === "tts" ? [voice] : [whisper]),
  } as never;
  const params = provider.params.parse({ tools: ["mock/voice"], ear: "mock/ear", takes: o.lengths.length, ...o.params });
  const input = { text: o.text ?? "मैंने एक वचन दिया है।", voice: "Asha", ...(o.keys === undefined ? {} : { keys: o.keys }) };
  const out = [];
  for await (const r of provider.run([{ unitId: "tts-0010", input, inputHash: "h", seed: 0 }], params, ctx)) out.push(r);
  return { result: out[0]!, asked, notes, listened, count: out.length };
}

describe("takes/best: several takes of a line, and the one that is heard right", () => {
  test("a take in which the key word is not heard loses to one in which it is", async () => {
    const r = await best({ lengths: [2500, 2600, 2700], heard: ["मैंने एक फचन दिया है", "मैंने एक वचन दिया है", "मैंने एक वजन दिया है"], keys: ["वचन"] });
    expect(r.count).toBe(1);
    expect(r.result).toMatchObject({ unitId: "tts-0010", ok: true, out: { durationMs: 2600, voice: "Asha" } });
    expect(r.notes.join()).toContain("take 2 of 3");
  });
  test("no take with the key word is a failure, before anything is painted, with what to do", async () => {
    const r = await best({ lengths: [2500, 2500], heard: ["मैंने एक फचन दिया है", "मैंने एक वजन दिया है"], keys: ["वचन"] });
    expect(r.result).toMatchObject({ ok: false, error: expect.stringMatching(/वचन.*2 takes.*later in the line/u) });
  });
  test("a line over 4 s is stopped here, with its length; a short one is only said", async () => {
    const long = await best({ lengths: [5100, 4900], heard: ["मैंने एक वचन दिया है", "मैंने एक वचन दिया है"] });
    expect(long.result).toMatchObject({ ok: false, error: expect.stringMatching(/4\.9 s.*2 to 4 s.*shorten/u) });
    const short = await best({ lengths: [900], heard: ["मैंने एक वचन दिया है"] });
    expect(short.result.ok).toBe(true);
    expect(short.notes.join()).toMatch(/0\.9 s/u);
  });
  test("a take of the right length wins over one that runs over, though both are heard", async () => {
    expect((await best({ lengths: [4600, 3200], heard: ["मैंने एक वचन दिया है", "मैंने एक वचन दिया है"] })).result).toMatchObject({ out: { durationMs: 3200 } });
  });
  test("each take is asked for by its number, and a full stop inside the line is a comma from the second on", async () => {
    const r = await best({ lengths: [2000, 2000], heard: ["चुप रह चल", "चुप रह चल"], text: "चुप रह। चल।" });
    expect(r.asked).toEqual([{ text: "चुप रह। चल।", take: 1 }, { text: "चुप रह, चल।", take: 2 }]);
  });
  test("each take is heard over the scene's own bed, not alone", async () => {
    const r = await best({ lengths: [2000], heard: ["मैंने एक वचन दिया है"], params: { bed: "sounds/night-forest.flac" } });
    expect(r.listened[0]).toContain("over-bed");
  });
});
