import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@core/config/load.ts";

/**
 * Maya 2 Native, voice Ritvik, for a Hindi run (ADR 0032 addendum). A fake sidecar speaks
 * each line as 250 ms words with a 400 ms pause between lines, and drops the LAST line of
 * the third group on its first attempt — the truncation the Ishwari arm showed.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-maya-"));
const jobs = join(dir, "jobs.jsonl");
const fake = join(dir, "python");
writeFileSync(join(dir, "fake.py"), `
import json, sys, wave
print(json.dumps({"type": "ready", "loadMs": 0}), flush=True)
for raw in sys.stdin:
    job = json.loads(raw)
    open(${JSON.stringify(jobs)}, "a").write(raw)
    lines = job["text"].split("\\n")
    if job["unitId"] == "maya-0002" and job["seed"] < 1000:  # the retry is another process: key on its seed
        lines = lines[:-1]
    words, t = [], 0
    for line in lines:
        for w in line.split():
            words.append({"word": w, "startMs": t, "endMs": t + 250}); t += 250
        t += 400
    ms = t
    with wave.open(job["outPath"], "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(24000)
        f.writeframes(b"\\x00\\x00" * int(24 * ms))
    print(json.dumps({"type": "result", "unitId": job["unitId"], "ok": True, "audioPath": job["outPath"],
                      "sampleRate": 24000, "audioDurationMs": ms, "words": words}), flush=True)
`);
writeFileSync(fake, `#!/bin/sh\nexec python3 ${join(dir, "fake.py")}\n`);
chmodSync(fake, 0o755);
const before = process.env["AVS_PYTHON"];
process.env["AVS_PYTHON"] = fake;
afterAll(() => {
  if (before === undefined) delete process.env["AVS_PYTHON"];
  else process.env["AVS_PYTHON"] = before;
});
const { default: provider } = await import("@providers/tts/mlx-maya2.ts");

const LINES = [
  "एक चींटी पहाड़ नहीं हिला सकती।", "लेकिन एक टीम हिला सकती है।", "ज़िंदगी मुश्किल होती है।",
  "मुश्किलें बड़ी लगती हैं।", "उन्हें छोटे कदमों में तोड़ो।", "गिरो, सीखो, फिर से धक्का दो।",
  "मदद माँगना कमज़ोरी नहीं, ताक़त है।", "तो मत कहो, मैं नहीं कर सकता।", "कहो, मुश्किल है, पर मैं कोशिश करता रहूँगा।",
];
const units = LINES.map((text, i) => ({ unitId: `tts-000${i}`, inputHash: `h${i}`, seed: i, input: { text } }));
const ctxFor = (language: string, notes: string[] = []) => ({
  workDir: dir, signal: new AbortController().signal,
  artifactPath: (_s: string, unitId: string, hash: string, ext: string) => join(dir, `${unitId}-${hash}.${ext}`),
  report: (_u: string, m: string) => notes.push(m), request: { language },
});
const collect = async (language: string, notes: string[] = [], lines: readonly object[] = units) => {
  const out: Array<{ unitId: string; ok: boolean; declined?: boolean; out?: { audioPath: string; durationMs: number } }> = [];
  for await (const r of provider.run(lines as never, provider.params.parse({}), ctxFor(language, notes) as never)) out.push(r as never);
  return out;
};

describe("mlx/maya2", () => {
  test("a run in another language is passed on to the next voice, unspoken", async () => {
    const out = await collect("en");
    expect(out.map((r) => r.declined)).toEqual(LINES.map(() => true));
    expect(existsSync(jobs)).toBe(false);
  });

  test("Hindi: three calls of three lines, the danda kept, Ritvik by default", async () => {
    const notes: string[] = [];
    const out = await collect("hi", notes);
    const sent = readFileSync(jobs, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { unitId: string; text: string; voice: string; seed: number });
    expect(sent.slice(0, 3).map((j) => j.text)).toEqual([LINES.slice(0, 3), LINES.slice(3, 6), LINES.slice(6, 9)].map((g) => g.join("\n")));
    expect(sent[0]?.voice).toBe("Ritvik");

    // The third group came back a line short: asked once more, with another seed.
    expect(sent.length).toBe(4);
    expect(sent[3]?.unitId).toBe("maya-0002");
    expect(sent[3]?.seed).not.toBe(sent[2]?.seed);
    expect(notes.join(" ")).toMatch(/maya-0002.*short/u);

    // One clip per shot, cut in the pauses: every line its own words plus half of each pause
    // beside it; a group's last line also keeps the silence after it (+400 ms here).
    expect(out.map((r) => r.unitId)).toEqual(units.map((u) => u.unitId));
    for (const [i, r] of out.entries()) {
      expect(r.ok).toBe(true);
      const words = LINES[i]!.split(" ").length;
      expect(r.out!.durationMs).toBeGreaterThanOrEqual(words * 250);
      expect(r.out!.durationMs).toBeLessThanOrEqual(words * 250 + (i % 3 === 2 ? 600 : 400));
      expect(statSync(r.out!.audioPath).size).toBeGreaterThan(44);
    }
  });

  const talk = (...said: Array<[voice: string, text: string]>) => said.map(([voice, text], i) => ({ unitId: `talk-${i}`, inputHash: `t${i}`, seed: i, input: { text, voice } }));
  const sentFor = async (lines: readonly object[]) => {
    writeFileSync(jobs, "");
    const out = await collect("hi", [], lines);
    return { out, sent: readFileSync(jobs, "utf8").trim().split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as { text: string; voice: string }) };
  };

  test("two characters: each speaks in their own voice, and no call has lines of both", async () => {
    const { out, sent } = await sentFor(talk(["Vasant", LINES[0]!], ["Ahana", LINES[1]!], ["Vasant", LINES[2]!], ["Ahana", LINES[3]!]));
    expect(sent.map((j) => [j.voice, j.text])).toEqual([["Vasant", `${LINES[0]}\n${LINES[2]}`], ["Ahana", `${LINES[1]}\n${LINES[3]}`]]);
    // Every line still comes back as its own shot's clip, as long as its own words.
    expect(new Map(out.map((r) => [r.unitId, r.ok]))).toEqual(new Map([0, 1, 2, 3].map((i) => [`talk-${i}`, true])));
    for (const r of out) expect(r.out!.durationMs).toBeGreaterThanOrEqual(LINES[Number(r.unitId.at(-1))]!.split(" ").length * 250);
  });

  test("a character with a Kokoro voice is passed on to Kokoro; the others are spoken here", async () => {
    const { out, sent } = await sentFor(talk(["hf_beta", LINES[0]!], ["Vasant", LINES[1]!]));
    expect(sent.map((j) => j.voice)).toEqual(["Vasant"]);
    expect(out.find((r) => r.unitId === "talk-0")).toMatchObject({ ok: false, declined: true });
    expect(out.find((r) => r.unitId === "talk-1")).toMatchObject({ ok: true });
  });

  test("the record of a line says who spoke it, and a style is heard: a slow line is longer", async () => {
    const plain = (await sentFor(talk(["Vasant", LINES[0]!]))).out[0]!;
    const slow = (await sentFor(talk(["Vasant", LINES[0]!]).map((u) => ({ ...u, inputHash: "slow", input: { ...u.input, style: "slow" } })))).out[0]!;
    expect(plain.out).toMatchObject({ voice: "Vasant" });
    expect(slow.out!.durationMs).toBeGreaterThan(plain.out!.durationMs * 1.08);
  });

  test("the weights doctor checks: the model, its Mimi codec, and the whisper that checks it", () => {
    expect(provider.weights?.(provider.params.parse({}))).toEqual([
      "maya-research/maya2-native", "kyutai/moshiko-pytorch-bf16", "mlx-community/whisper-large-v3-turbo",
    ]);
  });

  test("the voice is a profile param", () => {
    expect(provider.params.parse({ voice: "Abhay" }).voice).toBe("Abhay");
  });

  test("the chat profiles try Maya first and fall back to Kokoro, so English is unchanged", async () => {
    for (const id of ["hybrid-fast", "fast-animated"]) {
      const p = await loadProfile(`profiles/${id}.yaml`);
      expect(p.route["tts"]?.slice(0, 2)).toEqual(["mlx/maya2", "mlx/kokoro"]);
    }
  });
});
