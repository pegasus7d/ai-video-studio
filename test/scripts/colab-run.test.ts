import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

setDefaultTimeout(30_000); // each test starts several processes, and the Mac may be busy

/**
 * scripts/colab/run.sh against a stand-in `colab` that keeps "the VM" in a folder and logs
 * each call. What a real GPU does is measured in docs/experiments.md, not here.
 */
const FAKE = `#!/bin/bash
echo "$*" >> "$VM/calls"
case "$1" in
  sessions) [ -f "$VM/brain" ] && echo "[brain] gpu-l4-x | Hardware: L4"; [ -f "$VM/alive" ] && echo "[avs] gpu-t4-x | Hardware: T4"; exit 0 ;;
  new) if [ -f "$VM/brain" ] || [ -n "$FULL" ]; then echo "[colab] Allocation refused"; exit 1; fi; touch "$VM/alive" ;;
  stop) if [ "$3" = brain ]; then rm "$VM/brain"; else rm "$VM/alive"; fi ;;
  upload) [ -n "$NO_UPLINK" ] && [[ "$5" == *.ab ]] && { echo "Upload failed: runtime-proxy-token=SECRET&x timed out"; exit 1; }
    cp "$4" "$VM/$(basename "$5")" ;;
  download) cp "$VM/got.tgz" "$5" ;;
  exec) if [ -n "$HANG" ] && [ ! -f "$VM/hung" ]; then touch "$VM/hung"; exec sleep 30; fi
    if [ -n "$DROP" ] && [ ! -f "$VM/dropped" ]; then touch "$VM/dropped"; echo "$DROP" >&2; exit 1; fi
    case "$*" in
      *STEP=prepare*) [ -z "$NO_RELEASE" ] || [ -f "$VM/has-binary" ] || echo NEED_BINARY ;;
      *STEP=need*) [ -f "$VM/has-binary" ] || { echo NEED_BINARY; (cd "$VM"; ls sd.tgz.*) 2>/dev/null || true; } ;;
      *STEP=binary*) touch "$VM/has-binary" ;;
      *STEP=job*) [ -z "$JOB_SAYS" ] || { echo "$JOB_SAYS"; exit 1; }
        mkdir -p "$VM/out"; echo painted > "$VM/out/out.mp4"; tar czf "$VM/got.tgz" -C "$VM/out" . ;;
    esac ;;
esac
`;
let dir: string;
const at = (f: string) => join(dir, f);
const calls = () => (existsSync(at("calls")) ? readFileSync(at("calls"), "utf8") : "");
const run = (args: string[] = [at("shot"), at("got")], env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["bash", resolve("scripts/colab/run.sh"), ...args], {
    env: { ...process.env, VM: dir, PATH: `${dir}:${process.env["PATH"] ?? ""}`, AVS_COLAB_TGZ: at("saved.tgz"), PART: "30k", PAUSE: "0", ...env },
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const job = (env: Record<string, string> = {}) => run(undefined, env);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "colab-"));
  writeFileSync(at("colab"), FAKE);
  chmodSync(at("colab"), 0o755);
  mkdirSync(at("shot"));
  writeFileSync(at("shot/run.sh"), "true");
  mkdirSync(at("bin"));
  writeFileSync(at("bin/sd-cli"), crypto.getRandomValues(new Uint8Array(65536)));
  Bun.spawnSync(["tar", "czf", at("saved.tgz"), "-C", dir, "bin/sd-cli"]);
});

describe("a job on Colab", () => {
  test("the first starts a T4, sends the job alone, brings the result back and leaves the session up", () => {
    const r = job();
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(calls()).toContain("new -s avs --gpu T4 --high-mem"); // about 30 GB of weights wait in its RAM
    for (const s of ["prepare", "job"]) expect(calls()).toContain(`STEP=${s} `);
    expect(calls()).not.toContain("sd.tgz."); // the VM fetches the official build; the Mac's line is slow
    expect(calls()).not.toContain("stop");
    expect(readFileSync(at("got/out.mp4"), "utf8")).toBe("painted\n");
    expect(JSON.parse(readFileSync(at("got/timings.json"), "utf8"))).toMatchObject({ backend: "colab", gpu: "T4" });
  });

  test("when the official build does not run there, the saved one is sent, once for the session", () => {
    expect(job({ NO_RELEASE: "1" }).code).toBe(0);
    expect(calls()).toContain("sd.tgz.");
    expect(calls()).toContain("STEP=binary ");
    writeFileSync(at("calls"), "");
    expect(job({ NO_RELEASE: "1" }).code).toBe(0);
    expect(calls()).not.toContain("new -s");
    expect(calls()).not.toContain("sd.tgz.");
  });

  test("an upload that breaks says why, gives way to the next backend, and the next run sends only what is missing", () => {
    const broken = job({ NO_RELEASE: "1", NO_UPLINK: "1" });
    expect(broken.code).toBe(75);
    expect(broken.err).toContain("timed out");
    expect(broken.err + broken.out).not.toContain("SECRET");
    writeFileSync(at("calls"), "");
    expect(job({ NO_RELEASE: "1" }).code).toBe(0);
    expect(calls().match(/upload .*sd\.tgz\./g)).toHaveLength(1);
  });

  test("a job that fails there is the job's own failure: tried once, and no other backend is to pay for it", () => {
    const r = job({ JOB_SAYS: "the job failed: out of memory" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("the job failed: out of memory"); // stderr is what the film's error quotes
    expect(calls().match(/STEP=job/g)).toHaveLength(1);
    expect(existsSync(at("got/out.mp4"))).toBe(false);
  });

  test("a session lost during the job gives way to the next backend", () => {
    expect(job({ JOB_SAYS: "runtime died" }).code).toBe(75);
  });

  test("no GPU gives way at once: asked once", () => {
    const r = job({ FULL: "1" });
    expect(r.code).toBe(75);
    expect(r.err).toContain("no T4");
    expect(calls().match(/new -s avs/g)).toHaveLength(1);
  });

  test("when the account gives one GPU, the brain gives it up: the Mac can answer, and cannot paint as fast", () => {
    writeFileSync(at("brain"), "");
    expect(job().code).toBe(0);
    expect(calls()).toContain("stop -s brain");
  });

  test.each(["WebSocketConnectionClosedException: socket is already closed.", "RuntimeError: Connection was lost."])("a dropped connection is tried again: %s", (DROP) => {
    expect(job({ DROP }).code).toBe(0);
    expect(calls().match(/STEP=prepare/g)).toHaveLength(2);
  });

  test("a CLI that goes silent is killed and tried again", () => {
    expect(job({ HANG: "1", SILENCE: "3" }).code).toBe(0);
    expect(calls().match(/STEP=prepare/g)).toHaveLength(2);
  });

  test("a folder that is no job is refused before a session is started", () => {
    expect(run([at("bin"), at("got")]).code).toBe(1);
    expect(calls()).toBe("");
  });

  test("--stop stops the session", () => {
    job();
    expect(run(["--stop"]).code).toBe(0);
    expect(existsSync(at("alive"))).toBe(false);
  });
});
