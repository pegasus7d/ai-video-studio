import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider, { bucket, positive } from "@providers/image/mlx-z-image-turbo.ts";

/** A fake sidecar records its jobs and its environment, and fails each job: no image is read. */
const dir = mkdtempSync(join(tmpdir(), "avs-zimage-"));
const jobs = join(dir, "jobs.jsonl");
const env = join(dir, "env.txt");
const fake = join(dir, "python");
writeFileSync(fake, `#!/bin/sh
cat > ${jobs}
env | grep AVS_IMAGE > ${env}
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

const send = async (prompt: string, params: Record<string, unknown> = {}, canvas = { width: 1080, height: 1920 }) => {
  const units = [{ unitId: "image-0000", seed: 7, inputHash: "h", input: { prompt, ...canvas } }];
  const ctx = { artifactPath: () => join(dir, "0.png"), report: () => {}, signal: new AbortController().signal };
  for await (const r of provider.run(units as never, provider.params.parse(params), ctx as never)) expect(r.ok).toBe(false);
  return JSON.parse(readFileSync(jobs, "utf8").trim()) as Record<string, unknown>;
};

describe("mlx/z-image-turbo", () => {
  test("is a heavy image provider that names its weights, so `doctor --fetch` can pull them", () => {
    expect(provider.meta).toMatchObject({ id: "mlx/z-image-turbo", stage: "image", heavy: true });
    expect(provider.weights?.(provider.params.parse({}))).toEqual(["mflux-community/z-image-turbo-mflux-q4"]);
  });

  test("the model card's settings: 9 steps, the unit's seed, the turbo variant", async () => {
    const job = await send("an eagle on a cliff");
    expect(job).toMatchObject({ steps: 9, seed: 7, width: 720, height: 1280 });
    expect(readFileSync(env, "utf8")).toContain("AVS_IMAGE_VARIANT=z_image_turbo");
  });

  test("draws at the model's own sizes, in the canvas's orientation", () => {
    expect(bucket(1080, 1920, "1024")).toEqual({ width: 720, height: 1280 });
    expect(bucket(1920, 1080, "1024")).toEqual({ width: 1280, height: 720 });
    expect(bucket(1080, 1080, "1024")).toEqual({ width: 1024, height: 1024 });
    expect(bucket(1080, 1920, "1280")).toEqual({ width: 864, height: 1536 });
    expect(bucket(1920, 1080, "1280")).toEqual({ width: 1536, height: 864 });
  });

  test("the prompt only says what is there: it has no negative prompt to put the rest in", () => {
    expect(positive("a nest on a cliff, no people. cinematic still, no text, no letters")).toBe("a nest on a cliff. cinematic still");
    expect(positive("a harbour without boats, at dawn")).toBe("a harbour, at dawn");
    expect(positive("a snow-covered nose of a plane")).toBe("a snow-covered nose of a plane");
  });

  test("a reference folder makes it img2img; without one no reference is sent", async () => {
    writeFileSync(join(dir, "ref.png"), "x");
    expect(await send("an eagle", { referenceDir: dir, imageStrength: 0.3 })).toMatchObject({ referencePath: join(dir, "ref.png"), imageStrength: 0.3 });
    expect((await send("an eagle"))["referencePath"]).toBeUndefined();
  });
});
