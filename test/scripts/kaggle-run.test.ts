import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

setDefaultTimeout(30_000); // each test starts dozens of processes, and the Mac may be busy

/**
 * scripts/kaggle/run.sh against a stand-in `kaggle` that keeps the account in a folder and logs
 * each call. What the real one does is measured in docs/experiments.md, not here.
 */
const FAKE = `#!/bin/bash
echo "$*" >> "$K/calls"
folder() { while [ $# -gt 0 ]; do [ "$1" = -p ] && { echo "$2"; return; }; shift; done; }
case "$1 $2" in
  "config view") echo "- username: someone" ;;
  "quota --format") echo "[{\\"resource\\": \\"GPU\\", \\"used\\": \\"1.00h\\", \\"remaining\\": \\"\${LEFT:-29.00h}\\"}]" ;;
  "datasets status") [ -d "$K/\${3#*/}" ] && echo ready || { echo "403 Client Error"; exit 1; } ;;
  "datasets create"|"datasets version") f=$(folder "$@"); id=$(sed -n 's/.*"id": *"[^/]*\\/\\([^"]*\\)".*/\\1/p' "$f/dataset-metadata.json"); mkdir -p "$K/$id"; cp "$f"/* "$K/$id/" ;;
  "kernels push") [ -z "$REFUSE" ] || { echo "Kernel push error: $REFUSE"; exit 1; }
    cp "$(folder "$@")"/* "$K/"; echo "Kernel version 3 successfully pushed.  Please check progress at https://x" ;;
  "kernels status") echo "someone/avs-run has status \\"KernelWorkerStatus.\${STATUS:-COMPLETE}\\"" ;;
  "kernels output") f=$(folder "$@"); echo "\${LOG:-fine}" > "$f/avs-run.log"; [ "\${STATUS:-COMPLETE}" != COMPLETE ] || { echo film > "$f/out.mp4"; echo '{"total": 9}' > "$f/timings.json"; } ;;
esac
`;
let dir: string;
const at = (f: string) => join(dir, f);
const calls = () => (existsSync(at("calls")) ? readFileSync(at("calls"), "utf8") : "");
const run = (env: Record<string, string> = {}, args = [at("job"), at("got")]) => {
  const r = Bun.spawnSync(["bash", resolve("scripts/kaggle/run.sh"), ...args], {
    env: { ...process.env, K: dir, PATH: `${dir}:${process.env["PATH"] ?? ""}`, AVS_COLAB_TGZ: at("saved.tgz"), POLL: "0", ...env },
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
/** What tells the caller to go to the next machine, against a job that failed by itself. */
const NO_GPU = 75;
const sent = () => { mkdirSync(at("avs-sdcpp")); };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kaggle-"));
  writeFileSync(at("kaggle"), FAKE);
  chmodSync(at("kaggle"), 0o755);
  mkdirSync(at("job"));
  writeFileSync(at("job/run.sh"), "echo hi");
  mkdirSync(at("bin"));
  writeFileSync(at("bin/sd-cli"), "binary");
  Bun.spawnSync(["tar", "czf", at("saved.tgz"), "-C", dir, "bin/sd-cli"]);
});

describe("a job on Kaggle", () => {
  test("goes up private, on a T4 with internet, and its film comes back", () => {
    const r = run();
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    const kernel = JSON.parse(readFileSync(at("kernel-metadata.json"), "utf8"));
    expect(kernel).toMatchObject({ is_private: true, enable_gpu: true, enable_internet: true });
    expect(kernel.dataset_sources).toEqual(["someone/avs-sdcpp", "someone/avs-job"]);
    expect(calls()).toContain("--accelerator NvidiaTeslaT4");
    expect(calls()).not.toMatch(/datasets create.*(-u|--public)/);
    expect(readFileSync(at("got/out.mp4"), "utf8")).toBe("film\n");
    expect(r.out).toMatch(/wall \d+ s/);
  });

  test("the kernel is told which job it is, so it cannot run an older one", () => {
    run();
    const name = /^JOB = "(job-[0-9a-f]+\.bin)"/m.exec(readFileSync(at("kernel.py"), "utf8"))?.[1];
    expect(existsSync(at(`avs-job/${name}`))).toBe(true);
  });

  test("the binary is sent once", () => {
    run();
    writeFileSync(at("calls"), "");
    expect(run().code).toBe(0);
    expect(calls()).not.toContain("datasets create");
    expect(calls().match(/datasets version/g)).toHaveLength(1);
  });

  test("a check sends no files and says what the account is given", () => {
    const r = run({}, ["--check"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("gave a GPU and the internet");
    expect(calls()).not.toContain("datasets");
    expect(run({ STATUS: "ERROR", LOG: "NO_GPU: x; NO_INTERNET: y" }, ["--check"]).code).toBe(NO_GPU);
  });

  test("the first big upload waits for a check that a GPU is given", () => {
    const r = run({ STATUS: "ERROR", LOG: "NO_GPU: x" });
    expect(r.code).toBe(NO_GPU);
    expect(calls()).not.toContain("datasets create");
  });

  test("the log Kaggle gives as JSON is read as text", () => {
    sent();
    const r = run({ STATUS: "ERROR", LOG: String.raw`[{"stream_name":"stderr","time":1,"data":"sd-cli said:\nout of memory\n"}]` });
    expect(r.err).toContain("sd-cli said:\nout of memory");
  });

  test("a used-up week says so before anything is sent", () => {
    const r = run({ LEFT: "0.20h" });
    expect(r.code).toBe(NO_GPU);
    expect(r.err).toContain("0.20h");
    expect(calls()).not.toContain("datasets");
  });

  test("a refused push gives Kaggle's own words", () => {
    const r = run({ REFUSE: "Maximum batch GPU session count of 2 reached." });
    expect(r.code).toBe(NO_GPU);
    expect(r.err).toContain("Maximum batch GPU session count");
  });

  test("a run that stays in the queue is taken back, not waited for", () => {
    const r = run({ STATUS: "QUEUED", QUEUE: "0" });
    expect(r.code).toBe(NO_GPU);
    expect(calls()).toContain("kernels delete");
  });

  test("a machine without the GPU is not a failed job", () => {
    const r = run({ STATUS: "ERROR", LOG: "NO_GPU: is the phone verified?" });
    expect(r.code).toBe(NO_GPU);
    expect(r.err).toContain("phone");
  });

  test("a job that fails by itself shows its log and says it is not the GPU", () => {
    sent();
    const r = run({ STATUS: "ERROR", LOG: "sd-cli exited 1" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("sd-cli exited 1");
  });

  test("no kaggle or no token is a missing backend", () => {
    writeFileSync(at("kaggle"), "#!/bin/bash\necho 'Authentication required' >&2; exit 1\n");
    const r = run();
    expect(r.code).toBe(NO_GPU);
    expect(r.err).toContain("Authentication required");
  });
});
