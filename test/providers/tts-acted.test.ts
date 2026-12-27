import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The voices that act (ADR 0053). A fake sidecar "speaks" every word it is given at 250 ms,
 * and mumbles nothing for as long as a minute when the text has "गड़बड़" and the seed is a first one.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-acted-"));
const jobs = join(dir, "jobs.jsonl");
const fake = join(dir, "python");
writeFileSync(join(dir, "fake.py"), `
import json, sys, wave, os
print(json.dumps({"type": "ready", "loadMs": 0}), flush=True)
for raw in sys.stdin:
    job = json.loads(raw)
    open(${JSON.stringify(jobs)}, "a").write(json.dumps({**job, "engine": os.environ["AVS_VOICE_ENGINE"]}) + "\\n")
    bad = "गड़बड़" in job["text"] and job["seed"] < 1000 or "कभी नहीं" in job["text"]
    words = [] if bad else [{"word": w, "startMs": i * 250, "endMs": i * 250 + 250} for i, w in enumerate(job["text"].split())]
    if "मानी" in job["text"] and job["seed"] < 1000:  # Asha's angry line, 28 Dec 2026: said right, and then four seconds of invented words
        words += [{"word": w, "startMs": 3000 + i * 250, "endMs": 3250 + i * 250} for i, w in enumerate("मेरे पीद अट गए थी मालते मैं होगी".split())]
    ms = 29000 if bad else words[-1]["endMs"]
    with wave.open(job["outPath"], "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(24000)
        f.writeframes((b"\\x40\\x00\\xc0\\xff") * int(12 * ms))
    print(json.dumps({"type": "result", "unitId": job["unitId"], "ok": True, "audioPath": job["outPath"], "sampleRate": 24000, "audioDurationMs": ms, "words": words}), flush=True)
`);
writeFileSync(fake, `#!/bin/sh\nexec python3 ${join(dir, "fake.py")}\n`);
chmodSync(fake, 0o755);
const before = process.env["AVS_PYTHON"];
process.env["AVS_PYTHON"] = fake;
afterAll(() => { if (before === undefined) delete process.env["AVS_PYTHON"]; else process.env["AVS_PYTHON"] = before; });

type Sent = { unitId: string; engine: string; text: string; voice: string; seed: number; control: Record<string, unknown> };
type Got = { unitId: string; ok: boolean; declined?: boolean; error?: string; out?: { durationMs: number; voice: string; audioPath: string } };
async function speak(engine: "libra" | "zonos3" | "voxcpm2", lines: ReadonlyArray<Record<string, unknown>>, language = "hi") {
  const { default: provider } = await import(`@providers/tts/mlx-${engine}.ts`);
  writeFileSync(jobs, "");
  const notes: string[] = [];
  const ctx = {
    workDir: dir, signal: new AbortController().signal, request: { language }, report: (_u: string, m: string) => notes.push(m),
    artifactPath: (_s: string, u: string, h: string, ext: string) => join(dir, `${u}-${h}.${ext}`),
  };
  const out: Got[] = [];
  for await (const r of provider.run(lines.map((input, i) => ({ unitId: `tts-${i}`, inputHash: "h", seed: 77 + i, input })), provider.params.parse({}), ctx)) out.push(r);
  const sent = readFileSync(jobs, "utf8").trim().split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as Sent);
  return { out, sent, notes };
}
const BETAAL = "हा हा हा! राजा, तू फिर आ गया?";
const VIKRAM = "बस! बहुत हो गया, बेताल।";
const WOMAN = "धीरे बोलो… उस पेड़ पर कोई है।";

test("Betaal is asked for exactly as he was picked: voice, seed and control", async () => {
  const betaal = await speak("libra", [{ text: BETAAL, voice: "Bob", emotion: "laughing" }]);
  expect(betaal.sent[0]).toMatchObject({ engine: "libra", voice: "bob", seed: 2, text: BETAAL, control: { before: "<laugh> ", style: "dramatic" } });
});

test("a character has one voice and one seed on every line, whatever the feeling and wherever the line is", async () => {
  const { sent, out } = await speak("libra", [{ text: VIKRAM, voice: "Bob" }, { text: VIKRAM, voice: "Bob", emotion: "angry", intensity: 1 }, { text: VIKRAM, voice: "Bob", emotion: "angry", intensity: 3 }]);
  expect(sent.map((s) => [s.voice, s.seed])).toEqual([["bob", 2], ["bob", 2], ["bob", 2]]);
  expect(sent.map((s) => s.control)).toEqual([{}, { style: "dramatic" }, { before: "<shout> ", style: "dramatic" }]);
  expect(out.map((r) => r.out?.voice)).toEqual(["Bob", "Bob", "Bob"]);
});

test("a voice of another tool, the narrator's and another language are passed on, unspoken", async () => {
  const { out, sent } = await speak("libra", [{ text: VIKRAM, voice: "Vasant" }, { text: VIKRAM }]);
  expect(out.map((r) => r.declined)).toEqual([true, true]);
  expect(sent).toEqual([]);
  expect((await speak("libra", [{ text: "Hello.", voice: "Bob" }], "en")).out[0]?.declined).toBe(true);
});

test("a take in which the words are not heard is asked again; one that never says them fails instead of being kept", async () => {
  const again = await speak("libra", [{ text: "यह गड़बड़ वाली लाइन है।", voice: "Nina" }]);
  expect(again.sent.map((s) => s.seed)).toEqual([2, 1002]);
  expect(again.out[0]).toMatchObject({ ok: true });
  expect(again.out[0]!.out!.durationMs).toBeLessThan(5000);
  const never = await speak("libra", [{ text: "यह कभी नहीं बोला जाएगा।", voice: "Nina" }]);
  expect(never.sent).toHaveLength(3);
  expect(never.out[0]).toMatchObject({ ok: false });
});

test("a take that goes on with words of its own after the line is asked again", async () => {
  const { sent, out, notes } = await speak("voxcpm2", [{ text: "तुमने मेरी बात क्यों नहीं मानी?", voice: "Asha", emotion: "angry" }]);
  expect(sent.map((s) => s.seed)).toEqual([1, 1001]);
  expect(out[0]!.out!.durationMs).toBe(1500);
  expect(notes.join(" ")).toMatch(/words that are not in the line/u);
});

test("a laugh or a scream has no words to be heard, so it is not asked again", async () => {
  const { sent, out } = await speak("libra", [{ text: "हा हा हा हा हा!", voice: "Bob", emotion: "laughing" }]);
  expect(sent).toHaveLength(1);
  expect(out[0]?.ok).toBe(true);
});

test("a sound goes before the words, and is not made twice when the feeling has it already", async () => {
  expect((await speak("libra", [{ text: WOMAN, voice: "Nina", sound: "gasp" }])).sent[0]!.control["before"]).toBe("<gasp> ");
  expect((await speak("libra", [{ text: BETAAL, voice: "Bob", emotion: "laughing", sound: "laugh" }])).sent[0]!.control["before"]).toBe("<laugh> ");
});

test("a very quiet take is lifted until it can be heard in a film", async () => {
  const { out } = await speak("libra", [{ text: WOMAN, voice: "Nina", emotion: "scared" }]);
  const pcm = new Int16Array(readFileSync(out[0]!.out!.audioPath).buffer.slice(44));
  const rms = Math.sqrt(pcm.reduce((s, x) => s + (x / 32768) ** 2, 0) / pcm.length);
  expect(20 * Math.log10(rms)).toBeGreaterThan(-26); // it came out of the fake at -54 dB
});

test("Vikram and the scream are asked of ZONOS3 as they were picked; a feeling turns one dial on top of his own voice", async () => {
  const { sent } = await speak("zonos3", [
    { text: VIKRAM, voice: "Arjun", emotion: "angry" }, { text: "आआआह!", voice: "Ananya", emotion: "screaming" }, { text: VIKRAM, voice: "Arjun" }, { text: VIKRAM, voice: "Arjun", emotion: "angry", intensity: 3 },
  ]);
  const own = { "texture.deep": 2, "texture.authoritative": 2, "pitch.pitch": -1 };
  expect(sent.map((s) => [s.engine, s.voice, s.seed, s.control])).toEqual([
    ["zonos3", "Arjun_hi_M_1", 1, { controls: { ...own, "emotions.angry": 2 } }], ["zonos3", "Ananya_hi_F_1", 2, { controls: { "mood.arousal": 3 } }],
    ["zonos3", "Arjun_hi_M_1", 1, { controls: own }], ["zonos3", "Arjun_hi_M_1", 1, { controls: { ...own, "emotions.angry": 3 } }],
  ]);
});

test("a sound the tool cannot make is said to be missing, and the line is spoken without it", async () => {
  const { sent, notes, out } = await speak("zonos3", [{ text: WOMAN, voice: "Ananya", sound: "gasp" }]);
  expect(sent[0]!.control).toEqual({ controls: {} });
  expect(notes.join(" ")).toMatch(/cannot gasp/u);
  expect(out[0]?.ok).toBe(true);
});

test("the village woman is asked of VoxCPM2 as she was picked; a gasp it cannot make is said to be missing", async () => {
  const { sent, notes } = await speak("voxcpm2", [{ text: WOMAN, voice: "Asha", emotion: "scared" }, { text: WOMAN, voice: "Asha", sound: "gasp" }, { text: WOMAN, voice: "Asha", emotion: "laughing" }]);
  expect(sent.map((s) => [s.voice, s.seed])).toEqual([["asha", 1], ["asha", 1], ["asha", 1]]);
  expect(sent.map((s) => s.control)).toEqual([
    { instruct: "Village woman in her 30s, terrified, whispering very quietly, trembling breathy voice" }, { instruct: "Village woman in her 30s, natural, calm voice" },
    { instruct: "Village woman in her 30s, laughing out loud, playful voice", before: "[laughing] " },
  ]);
  expect(notes.join(" ")).toMatch(/cannot gasp/u);
});
