import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** scripts/colab/comfy.sh against a stand-in `colab` that logs its calls and answers every step with success. */
const FAKE = `#!/bin/bash
echo "$*" >> "$VM/calls"
case "$1" in
  sessions) cat "$VM/sessions" 2>/dev/null || echo "[colab] No active sessions found on server." ;;
  new) echo "[comfy] gpu" > "$VM/sessions" ;;
  upload) cp "$4" "$VM/$(basename "$5")" ;;
  exec) echo "$FAIL@done \${FAIL:+1}\${FAIL:-0}"; echo "@exit 0" ;;
esac
`;
let dir: string;
const at = (f: string) => join(dir, f);
const run = (args: string[], env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["bash", resolve("scripts/colab/comfy.sh"), ...args], { env: { ...process.env, HF_TOKEN: "", PAUSE: "0", VM: dir, PATH: `${dir}:${process.env["PATH"] ?? ""}`, ...env } });
  return { code: r.exitCode, err: r.stderr.toString(), calls: existsSync(at("calls")) ? readFileSync(at("calls"), "utf8") : "" };
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "colab-comfy-"));
  writeFileSync(at("colab"), FAKE);
  chmodSync(at("colab"), 0o755);
});

describe("ComfyUI on Colab", () => {
  test("installs with the same script as the Mac, with the node packs asked for, and listens only inside the VM", () => {
    const r = run(["up", "L4", "gguf", "ltx"]);
    expect(r).toMatchObject({ code: 0, err: "" });
    expect(r.calls).toContain("new -s comfy --gpu L4 --high-mem");
    expect(readFileSync(at("install.sh"), "utf8")).toBe(readFileSync("scripts/comfy/install.sh", "utf8"));
    expect(r.calls).toContain("COMFY_SYSTEM=1 bash scripts/comfy/install.sh gguf ltx");
    expect(r.calls).toContain("--listen 127.0.0.1");
  });
  test("starting the server gives the VM's kernel back: the server does not hold the call open", () => {
    const start = /CMD=(cd \/content\/avs\/vendor[\s\S]*?) -f \//u.exec(run(["up"]).calls)?.[1];
    // Nobody answers until the server has written its log line; the server then goes on for 25 s, far longer than a busy Mac needs to start it.
    writeFileSync(at("curl"), `#!/bin/bash\ngrep -q up ${at("server.log")} 2>/dev/null\n`);
    writeFileSync(at("python3"), "#!/bin/bash\necho up; exec sleep 25\n");
    for (const f of ["curl", "python3"]) chmodSync(at(f), 0o755);
    const t0 = performance.now();
    const r = Bun.spawnSync([Bun.which("python3")!, resolve("scripts/colab/remote_sh.py")], { env: { ...process.env, PATH: `${dir}:${process.env["PATH"] ?? ""}`, CMD: start!.replaceAll("/content/avs", dir) } });
    expect(r.stdout.toString()).toContain("@exit 0");
    expect(performance.now() - t0).toBeLessThan(15_000);
  });
  test("one GPU at a time: another session on the account is left alone and nothing is started", () => {
    writeFileSync(at("sessions"), "[h3] gpu-l4\n");
    const r = run(["up"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("[h3]");
    expect(r.calls).not.toContain("new");
    expect(r.calls).not.toContain("stop");
  });
  test("the Hugging Face token travels in a file, never on a command line, and is taken off the VM", () => {
    writeFileSync(at("sessions"), "[comfy] gpu\n");
    const r = run(["fetch", "ltx"], { HF_TOKEN: "hf_secret" });
    expect(r.code).toBe(0);
    expect(r.calls).not.toContain("hf_secret");
    expect(readFileSync(at(".hf"), "utf8")).toBe("hf_secret");
    expect(r.calls).toContain("rm -f /content/avs/.hf");
    expect(run(["fetch", "h3"]).code).toBe(0);
    expect(run(["fetch", "ltx"]).err).toContain("Hugging Face");
  });
  test.each(["seedvr2", "relayvsr", "h3-shot"])("fetches %s without a token: its weights are open", (set) => {
    writeFileSync(at("sessions"), "[comfy] gpu\n");
    const r = run(["fetch", set]);
    expect(r.code).toBe(0);
    expect(r.calls).toContain(`fetch.sh ${set} models`);
  });
  test("a step that fails on the VM is a failure here", () => {
    expect(run(["up"], { FAIL: "boom" }).code).not.toBe(0);
  });
});
