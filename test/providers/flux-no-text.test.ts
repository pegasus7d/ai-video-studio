import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * FLUX is never asked for lettering it cannot spell. The scrub lives in this provider,
 * the only one that draws from a prompt: in the image stage it would move every image
 * artifact of every film, the mock demo's included (the `ir-compat` gate).
 *
 * A fake sidecar records the jobs it is sent and fails each one, so no image is read.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-flux-nt-"));
const jobs = join(dir, "jobs.jsonl");
const fake = join(dir, "python");
writeFileSync(fake, `#!/bin/sh
cat > ${jobs}
echo '{"type":"ready","loadMs":0}'
echo '{"type":"result","unitId":"image-0000","ok":false,"error":"fake"}'
`);
chmodSync(fake, 0o755);
const before = process.env["AVS_PYTHON"];
process.env["AVS_PYTHON"] = fake;
afterAll(() => {
  if (before === undefined) delete process.env["AVS_PYTHON"];
  else process.env["AVS_PYTHON"] = before;
});
const { default: flux } = await import("@providers/image/mlx-flux2-klein.ts");

describe("mlx/flux2-klein and text", () => {
  test("the sidecar receives the prompt without the ask for labels", async () => {
    const units = [{
      unitId: "image-0000", seed: 3, inputHash: "h",
      input: { prompt: "A rainbow spectrum, with each color labeled", width: 1080, height: 1920 },
    }];
    const ctx = { artifactPath: () => join(dir, "0.png"), report: () => {}, signal: new AbortController().signal };
    for await (const r of flux.run(units as never, flux.params.parse({}), ctx as never)) expect(r.ok).toBe(false);

    const sent = JSON.parse(readFileSync(jobs, "utf8").trim()) as { prompt: string; seed: number };
    expect(sent.prompt).toBe("A rainbow spectrum, no text, no letters");
    expect(sent.seed).toBe(3);
  });
});
