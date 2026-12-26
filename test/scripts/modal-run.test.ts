import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

setDefaultTimeout(30_000); // each test starts several processes, and the Mac may be busy

/** scripts/modal/run.sh against a stand-in for the `modal` package, which runs the functions here. */
let dir: string;
const at = (f: string) => join(dir, f);
const read = (f: string) => (existsSync(at(f)) ? readFileSync(at(f), "utf8") : "");
const script = (f: string, body: string) => { writeFileSync(at(f), `#!/bin/bash\n${body}\n`); chmodSync(at(f), 0o755); };
const run = (env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["bash", resolve("scripts/modal/run.sh"), at("job"), at("got")], {
    env: { ...process.env, FAKE: dir, PATH: `${dir}:${process.env["PATH"] ?? ""}`, PYTHONPATH: resolve("test/scripts/fake-modal"), PYTHONDONTWRITEBYTECODE: "1",
      AVS_MODAL_PY: "python3", AVS_MODAL_TOKEN: at("modal.toml"), AVS_MODAL_LEDGER: at("conf/spend.jsonl"), AVS_MODAL_ROOT: at("box"), AVS_MODAL_VOLUME: at("volume"), AVS_COLAB_TGZ: at("sd.tgz"), ...env },
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const NO_GPU = 75;
const spent = (usd: number, when = new Date().toISOString()) => {
  mkdirSync(at("conf"), { recursive: true });
  writeFileSync(at("conf/spend.jsonl"), `${JSON.stringify({ id: "old", at: when, usd })}\n`);
};
const ledger = () => Object.fromEntries(read("conf/spend.jsonl").trim().split("\n").map((l) => JSON.parse(l) as { id: string; usd: number }).map((e) => [e.id, e.usd]));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "modal-"));
  for (const d of ["job", "bin", "volume"]) mkdirSync(at(d));
  writeFileSync(at("modal.toml"), "SECRET-TOKEN");
  script("bin/sd-cli", "echo painted");
  Bun.spawnSync(["tar", "czf", at("sd.tgz"), "-C", dir, "bin/sd-cli"]);
  script("nvidia-smi", "echo 'NVIDIA L4, 23034 MiB'");
  writeFileSync(at("job/prepare.sh"), "echo weights > m/w");
  writeFileSync(at("job/run.sh"), 'cat m/w > "$OUT/film"; bin/sd-cli >> "$OUT/film"');
});

describe("a job on Modal", () => {
  test("fetches the weights without a GPU, paints on an L4, and brings the film back with its price", () => {
    const r = run();
    expect(r.err).not.toContain("Traceback");
    expect(r.code).toBe(0);
    expect(read("calls").match(/spawn .*/g)).toEqual(["spawn prepare None", "spawn paint L4"]);
    expect(read("got/film")).toBe("weights\npainted\n");
    expect(JSON.parse(read("got/timings.json"))).toMatchObject({ gpu: "L4", usd: expect.any(Number) as number });
    expect(r.out).toMatch(/\$0\.\d+/);
  });

  test("an A100 can be asked for, and another card cannot", () => {
    run({ GPU: "A100-40GB" });
    expect(read("calls")).toContain("spawn paint A100-40GB");
    expect(run({ GPU: "B200" }).err).toContain("B200");
  });

  test("a job that could take the month past $25 is refused before anything runs", () => {
    spent(24.9);
    const r = run();
    expect(r.code).toBe(NO_GPU);
    expect(r.err).toContain("$25");
    expect(read("calls")).not.toContain("spawn");
  });

  test("last month's spend does not count", () => {
    spent(24.9, "2020-01-05T00:00:00Z");
    expect(run().code).toBe(0);
  });

  test("Modal's own figure counts when the plan gives one and it is the higher", () => {
    expect(run({ BILLED: "24.95" }).code).toBe(NO_GPU);
    spent(24.9);
    expect(run({ BILLED: "1" }).code).toBe(NO_GPU);
  });

  test("the worst case is written down first, and corrected to what it cost", () => {
    run();
    const [, usd] = Object.entries(ledger())[0]!;
    const first = JSON.parse(read("conf/spend.jsonl").split("\n")[0]!) as { usd: number };
    expect(first.usd).toBeGreaterThan(0.1);
    expect(usd).toBeLessThan(first.usd);
  });

  test("a ledger that cannot be read stops the job: it is not a month without spending", () => {
    spent(1);
    writeFileSync(at("conf/spend.jsonl"), "{broken");
    const r = run();
    expect(r.code).not.toBe(0);
    expect(read("calls")).not.toContain("spawn");
  });

  test("no GPU in time: the call is taken back and the next machine is asked", () => {
    const r = run({ SAY: "no-gpu" });
    expect(r.code).toBe(NO_GPU);
    expect(read("calls")).toContain("cancel");
  });

  test("a paint that hangs is ended, and is the job's failure", () => {
    expect(run({ SAY: "slow" }).code).toBe(1);
    expect(read("calls")).toContain("cancel");
  });

  test("without a token, or with a dead one, the next machine is asked; the token is never shown", () => {
    const dead = run({ SAY: "auth" });
    expect(dead.code).toBe(NO_GPU);
    expect(dead.out + dead.err).not.toContain("SECRET");
    const none = run({ AVS_MODAL_TOKEN: at("nowhere") });
    expect(none.code).toBe(NO_GPU);
    expect(none.err).toContain("token new");
  });

  test("a job that fails by itself says why", () => {
    writeFileSync(at("job/run.sh"), "echo out of memory; exit 3");
    const r = run();
    expect(r.code).toBe(1);
    expect(r.err).toContain("out of memory");
  });
});
