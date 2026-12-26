import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@core/config/load.ts";

/**
 * The inference audit, B6: whisper-small spells Hindi loosely and times it on what it
 * misheard. A Hindi run is timed by large-v3-turbo; English keeps small. The fake sidecar
 * answers with the model it was started with.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-stt-"));
const fake = join(dir, "python");
writeFileSync(fake, `#!/bin/sh
echo '{"type":"ready","loadMs":0}'
while read -r _; do printf '{"type":"result","unitId":"u","ok":true,"words":[{"word":"%s","startMs":0,"endMs":1}]}\\n' "$AVS_STT_MODEL"; done
`);
chmodSync(fake, 0o755);
const before = process.env["AVS_PYTHON"];
process.env["AVS_PYTHON"] = fake;
afterAll(() => {
  if (before === undefined) delete process.env["AVS_PYTHON"];
  else process.env["AVS_PYTHON"] = before;
});
const { default: stt } = await import("@providers/stt/mlx-whisper.ts");
const SMALL = "mlx-community/whisper-small-mlx";
const TURBO = "mlx-community/whisper-large-v3-turbo";

const modelFor = async (runLanguage: string, params: object = {}): Promise<string | undefined> => {
  const ctx = { signal: new AbortController().signal, report: () => {}, request: { language: runLanguage } };
  for await (const r of stt.run([{ unitId: "u", seed: 0, inputHash: "h", input: { audioPath: "a.wav", text: "x" } }] as never, stt.params.parse(params), ctx as never)) {
    return r.ok ? r.out.words[0]?.word : r.error;
  }
  return undefined;
};

describe("the whisper that times the captions", () => {
  test("Hindi goes to large-v3-turbo, English stays on small", async () => {
    expect(await modelFor("hi")).toBe(TURBO);
    expect(await modelFor("en")).toBe(SMALL);
  });

  test("a pinned language counts as the language", async () => {
    expect(await modelFor("en", { language: "hi" })).toBe(TURBO);
  });

  test("a profile that names the small model still gets turbo for Hindi", async () => {
    const p = await loadProfile("profiles/voiced.yaml");
    expect(await modelFor("hi", p.providers["mlx/whisper-small"] as object)).toBe(TURBO);
  });

  test("doctor checks both weights", () => {
    expect(stt.weights?.(stt.params.parse({}))).toEqual([SMALL, TURBO]);
  });
});
