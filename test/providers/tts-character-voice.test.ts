import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** mlx/kokoro speaks a character's line in that character's voice, and any other in the run's (ADR 0044). In its own process: the sidecar's path is read once. */
test("a line with a voice of its own is spoken in it, by that voice's language; one without is the narrator's", () => {
  const dir = mkdtempSync(join(tmpdir(), "kokoro-"));
  const python = join(dir, "python");
  writeFileSync(python, `#!/bin/bash\ncat > ${dir}/jobs\n`);
  chmodSync(python, 0o755);
  const code = `
    const { default: kokoro } = await import("@providers/tts/mlx-kokoro.ts");
    const units = [{ text: "Hello." }, { text: "Hi.", voice: "bf_emma" }].map((input, i) => ({ unitId: "tts-" + i, inputHash: "h", seed: 0, input }));
    const ctx = { request: { language: "en" }, report() {}, artifactPath: () => "/x.wav", signal: new AbortController().signal };
    for await (const _ of kokoro.run(units, kokoro.params.parse({}), ctx));
    console.log(await Bun.file("${dir}/jobs").text());`;
  const r = Bun.spawnSync([process.execPath, "-e", code], { env: { ...process.env, AVS_PYTHON: python } });
  const jobs = r.stdout.toString().trim().split("\n").map((l) => JSON.parse(l) as { voice: string; langCode: string });
  expect(jobs.map((j) => [j.voice, j.langCode])).toEqual([["af_heart", "a"], ["bf_emma", "b"]]);
});

test("a voice of Maya's that comes here because Maya could not run is the language's Kokoro voice, and that is said", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kokoro-"));
  const python = join(dir, "python");
  writeFileSync(python, `#!/bin/bash\ncat > ${dir}/jobs\n`);
  chmodSync(python, 0o755);
  const code = `
    const { default: kokoro } = await import("@providers/tts/mlx-kokoro.ts");
    const ctx = { request: { language: "hi" }, report: (_u, m) => console.log(m), artifactPath: () => "/x.wav", signal: new AbortController().signal };
    for await (const _ of kokoro.run([{ unitId: "tts-0", inputHash: "h", seed: 0, input: { text: "चलो।", voice: "Vasant" } }], kokoro.params.parse({}), ctx));`;
  const r = Bun.spawnSync([process.execPath, "-e", code], { env: { ...process.env, AVS_PYTHON: python } });
  expect(JSON.parse(await Bun.file(join(dir, "jobs")).text())).toMatchObject({ voice: "hf_alpha", langCode: "h" });
  expect(r.stdout.toString()).toContain("Kokoro has no Vasant");
});

test("two characters are never both given the one stand-in voice: their lines fail before anything is painted", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kokoro-"));
  const python = join(dir, "python");
  writeFileSync(python, `#!/bin/bash\ncat > ${dir}/jobs\n`);
  chmodSync(python, 0o755);
  const code = `
    const { default: kokoro } = await import("@providers/tts/mlx-kokoro.ts");
    const units = ["Vasant", "Ahana"].map((voice, i) => ({ unitId: "tts-" + i, inputHash: "h", seed: 0, input: { text: "चलो।", voice } }));
    const ctx = { request: { language: "hi" }, report() {}, artifactPath: () => "/x.wav", signal: new AbortController().signal };
    for await (const r of kokoro.run(units, kokoro.params.parse({}), ctx)) console.log(r.ok, r.error);`;
  const r = Bun.spawnSync([process.execPath, "-e", code], { env: { ...process.env, AVS_PYTHON: python } });
  expect(r.stdout.toString().trim().split("\n")).toHaveLength(2);
  expect(r.stdout.toString()).toContain("false Vasant and Ahana could not speak");
});
