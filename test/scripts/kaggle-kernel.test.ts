import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

setDefaultTimeout(30_000); // each test starts dozens of processes, and the Mac may be busy

/** The kernel's half of scripts/kaggle/run.sh, with folders for Kaggle's and a stand-in for nvidia-smi. */
let dir: string;
const at = (f: string) => join(dir, f);
const tar = (to: string, from: string) => Bun.spawnSync(["tar", "czf", at(to), "-C", at(from), "."]);
/** `web` is what stands for the internet: a file is there, or it is not. */
const run = (job: string, web = `file://${resolve("package.json")}`) => {
  writeFileSync(at("kernel.py"), readFileSync(resolve("scripts/kaggle/kernel.py"), "utf8").replace("@JOB@", job));
  const r = Bun.spawnSync(["python3", at("kernel.py")], {
    env: { ...process.env, PATH: `${dir}:/usr/bin:/bin`, AVS_KAGGLE_INPUT: at("input"), AVS_KAGGLE_ROOT: at("root"), AVS_KAGGLE_OUT: at("out"), AVS_KAGGLE_PING: web },
  });
  return { code: r.exitCode, said: r.stdout.toString() + r.stderr.toString() };
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kernel-"));
  for (const d of ["input/datasets/me/a", "input/datasets/me/b", "sd/bin", "job"]) mkdirSync(at(d), { recursive: true });
  writeFileSync(at("sd/bin/sd-cli"), "the binary");
  writeFileSync(at("job/run.sh"), 'cat bin/sd-cli > "$OUT/film"');
  tar("input/datasets/me/a/sdcpp.bin", "sd");
  tar("input/datasets/me/b/job-1.bin", "job");
  writeFileSync(at("nvidia-smi"), "#!/bin/bash\necho 'Tesla T4, 15360 MiB'\n");
  chmodSync(at("nvidia-smi"), 0o755);
});

describe("the kernel", () => {
  test("runs the job beside sd-cli and says what it took", () => {
    expect(run("job-1.bin").code).toBe(0);
    expect(readFileSync(at("out/film"), "utf8")).toBe("the binary");
    expect(JSON.parse(readFileSync(at("out/timings.json"), "utf8"))).toMatchObject({ gpus: ["Tesla T4, 15360 MiB"], total: expect.any(Number) as number });
  });

  test("a failed job fails the kernel", () => {
    writeFileSync(at("job/run.sh"), "exit 3");
    tar("input/datasets/me/b/job-1.bin", "job");
    expect(run("job-1.bin").code).toBe(3);
  });

  test("an account that gets no GPU and no internet hears of both", () => {
    writeFileSync(at("nvidia-smi"), "#!/bin/bash\nexit 9\n");
    const r = run("job-1.bin", "file:///nowhere");
    expect(r.code).not.toBe(0);
    expect(r.said).toContain("NO_GPU");
    expect(r.said).toContain("NO_INTERNET");
  });

  test("a check needs no input", () => {
    expect(run("").code).toBe(0);
  });

  test("another job than the one asked for is not run", () => {
    expect(run("job-2.bin").said).toContain("job-2.bin is not among the inputs");
  });
});
