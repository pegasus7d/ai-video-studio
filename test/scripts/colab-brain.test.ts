import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** scripts/colab/brain.sh against stand-ins for colab, ssh and curl; the real T4 is in docs/experiments.md. */
const COLAB = `echo "colab $*" >> "$D/calls"
case "$1" in
  sessions) [ -f "$D/repaint" ] && echo "[avs] gpu-t4-x | Hardware: T4"; [ -f "$D/alive" ] && echo "[brain] gpu-l4-x | Hardware: L4"; exit 0 ;;
  new) if [ -f "$D/repaint" ]; then echo "[colab] Allocation refused"; exit 1; fi; touch "$D/alive" ;;
  stop) rm "$D/alive" ;;
  exec) [ -z "$BREAK" ] || { echo "$BREAK" >&2; exit 1; } ;;
esac`;
const SSH = `echo "ssh $*" >> "$D/calls"
case "$*" in
  *"-O check"*) [ -f "$D/tunnel" ] ;;
  *"-O exit"*) rm -f "$D/tunnel" ;;
  *) touch "$D/tunnel" ;;
esac`;
const CURL = `echo "curl $*" >> "$D/calls"
case "$*" in
  *11435/api/ps*) [ -f "$D/tunnel" ] && echo '{"models":[{"name":"qwen3.5-35b-a3b:latest","size":100,"size_vram":80}]}' ;;
esac`;
let dir: string;
const at = (f: string) => join(dir, f);
const calls = () => (existsSync(at("calls")) ? readFileSync(at("calls"), "utf8") : "");
const brain = (args: string[], env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["bash", resolve("scripts/colab/brain.sh"), ...args], {
    env: { ...process.env, D: dir, PATH: `${dir}:${process.env["PATH"] ?? ""}`, AVS_BRAIN_SOCK: at("sock"), ...env },
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "brain-"));
  for (const [f, body] of [["colab", COLAB], ["ssh", SSH], ["curl", CURL]] as const) {
    writeFileSync(at(f), `#!/bin/bash\n${body}\n`);
    chmodSync(at(f), 0o755);
  }
});

describe("the brain on Colab", () => {
  test("up starts its own session, loads the model and opens the tunnel", () => {
    const r = brain(["up"]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(calls()).toContain("colab new -s brain --gpu L4");
    expect(calls()).toContain("STEP=brain ");
    expect(calls()).toContain("-L 127.0.0.1:11435:127.0.0.1:11434");
    expect(r.out).toContain("80% on the GPU");
  });

  test("up again keeps the session and the tunnel", () => {
    brain(["up"]);
    writeFileSync(at("calls"), "");
    expect(brain(["up"]).code).toBe(0);
    expect(calls()).not.toContain("colab new");
    expect(calls()).not.toContain("-L 127.0.0.1");
  });

  test("a tunnel left over from a VM that ended is not taken for the new one", () => {
    writeFileSync(at("tunnel"), "");
    expect(brain(["up"]).code).toBe(0);
    expect(calls()).toContain("-L 127.0.0.1:11435");
  });

  test("up fails, and opens no tunnel, when the model does not load", () => {
    const r = brain(["up"], { BREAK: "ollama: out of memory" });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("out of memory");
    expect(existsSync(at("tunnel"))).toBe(false);
    expect(existsSync(at("alive"))).toBe(false); // it would cost units for nothing
  });

  test("up leaves a repaint its GPU, asks once, and says that the Mac answers", () => {
    writeFileSync(at("repaint"), "");
    const r = brain(["up"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("the Mac answers");
    expect(calls().match(/colab new/g)).toHaveLength(1);
    expect(calls()).not.toContain("colab stop");
  });

  test("GPU=T4 asks for the cheaper one", () => {
    expect(brain(["up"], { GPU: "T4" }).code).toBe(0);
    expect(calls()).toContain("colab new -s brain --gpu T4");
  });

  test("down closes the tunnel and stops the session", () => {
    brain(["up"]);
    expect(brain(["down"]).code).toBe(0);
    expect([existsSync(at("tunnel")), existsSync(at("alive"))]).toEqual([false, false]);
  });

  test("status says who answers, and starts nothing", () => {
    expect(brain(["status"]).out).toContain("the Mac answers");
    expect(calls()).not.toContain("colab new");
    brain(["up"]);
    expect(brain(["status"]).out).toContain("Colab answers");
  });

  test("anything else is refused", () => {
    expect(brain(["sideways"]).err).toContain("up|down|status");
    expect(calls()).toBe("");
  });
});
