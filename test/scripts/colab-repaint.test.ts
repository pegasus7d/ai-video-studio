import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * scripts/colab/repaint.sh against a stand-in `colab` that keeps "the VM" in a folder and logs
 * each call. What the real T4 does is measured in docs/experiments.md, not here.
 */
const FAKE = `#!/bin/bash
echo "$*" >> "$VM/calls"
case "$1" in
  sessions) [ -f "$VM/brain" ] && echo "[brain] gpu-l4-x | Hardware: L4"; [ -f "$VM/alive" ] && echo "[avs] gpu-t4-x | Hardware: T4 | Shape: Standard | Variant: GPU"; exit 0 ;;
  new) if [ -f "$VM/brain" ]; then echo "[colab] Allocation refused"; exit 1; fi; touch "$VM/alive" ;;
  stop) if [ "$3" = brain ]; then rm "$VM/brain"; else rm "$VM/alive"; fi ;;
  upload) [ -n "$NO_UPLINK" ] && [[ "$5" == *.ab ]] && { echo "Upload failed: runtime-proxy-token=SECRET&x timed out"; exit 1; }
    cp "$4" "$VM/$(basename "$5")" ;;
  download) echo painted > "$5" ;;
  exec) if [ -n "$HANG" ] && [ ! -f "$VM/hung" ]; then touch "$VM/hung"; exec sleep 30; fi
    if [ -n "$DROP" ] && [ ! -f "$VM/dropped" ]; then touch "$VM/dropped"; echo "$DROP" >&2; exit 1; fi
    case "$*" in
      *STEP=need*) [ -f "$VM/has-binary" ] || { echo NEED_BINARY; (cd "$VM"; ls sd.tgz.*) 2>/dev/null || true; } ;;
      *STEP=binary*) touch "$VM/has-binary" ;;
      *STEP=render*) exit "\${RENDER_EXIT:-0}" ;;
    esac ;;
esac
`;
let dir: string;
const at = (f: string) => join(dir, f);
const calls = () => (existsSync(at("calls")) ? readFileSync(at("calls"), "utf8") : "");
const run = (args: string[], env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["bash", resolve("scripts/colab/repaint.sh"), ...args], {
    env: { ...process.env, VM: dir, PATH: `${dir}:${process.env["PATH"] ?? ""}`, AVS_COLAB_TGZ: at("saved.tgz"), PART: "30k", PAUSE: "0", ...env },
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const shot = (size = "480x832") => [at("depth"), at("ref.png"), at("prompt.txt"), size, at("out.mp4")];
const PROMPT = `An eagle's "nest" $HOME \`x\`, 朝`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "colab-"));
  writeFileSync(at("colab"), FAKE);
  chmodSync(at("colab"), 0o755);
  mkdirSync(at("depth"));
  for (let i = 0; i < 17; i++) writeFileSync(at(`depth/${String(i).padStart(4, "0")}.png`), "png");
  writeFileSync(at("ref.png"), "x");
  mkdirSync(at("bin"));
  writeFileSync(at("bin/sd-cli"), crypto.getRandomValues(new Uint8Array(65536)));
  Bun.spawnSync(["tar", "czf", at("saved.tgz"), "-C", dir, "bin/sd-cli"]);
  writeFileSync(at("prompt.txt"), PROMPT);
});

describe("repaint on Colab", () => {
  test("a first shot starts a T4, sends the binary and the shot, and leaves the session up", () => {
    const r = run(shot());
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(calls()).toContain("new -s avs --gpu T4");
    expect(calls()).toContain("STEP=binary");
    expect(calls()).not.toContain("stop");
    expect(readFileSync(at("out.mp4"), "utf8")).toBe("painted\n");
    expect(r.out).toMatch(/setup \d+ s, render \d+ s/);
  });

  test("the prompt reaches the VM byte for byte, beside only the frames", () => {
    run(shot());
    const tar = (...a: string[]) => Bun.spawnSync(["tar", ...a]).stdout.toString();
    expect(tar("xzOf", at("job.tgz"), "./prompt.txt")).toBe(PROMPT);
    expect(tar("tzf", at("job.tgz")).match(/control\/.+/g)).toHaveLength(17);
  });

  test("a second shot reuses the session and does not send the binary again", () => {
    run(shot());
    writeFileSync(at("calls"), "");
    expect(run(shot()).code).toBe(0);
    expect(calls()).not.toContain("new -s");
    expect(calls()).not.toContain("sd.tgz.");
  });

  test("an upload that breaks says why, and the next run sends only what is missing", () => {
    const broken = run(shot(), { NO_UPLINK: "1" });
    expect(broken.code).not.toBe(0);
    expect(broken.err).toContain("timed out");
    expect(broken.err + broken.out).not.toContain("SECRET");
    writeFileSync(at("calls"), "");
    expect(run(shot()).code).toBe(0);
    expect(calls().match(/upload .*sd\.tgz\./g)).toHaveLength(1);
  });

  test("a failed render fails the script and writes no film", () => {
    expect(run(shot(), { RENDER_EXIT: "3" }).code).not.toBe(0);
    expect(existsSync(at("out.mp4"))).toBe(false);
  });

  test.each([
    "WebSocketConnectionClosedException: socket is already closed.",
    "RuntimeError: Connection was lost.",
  ])("tried again: %s", (DROP) => {
    expect(run(shot(), { DROP }).code).toBe(0);
    expect(calls().match(/STEP=need/g)).toHaveLength(2);
  });

  test("a CLI that goes silent is killed and tried again", () => {
    const t0 = performance.now();
    expect(run(shot(), { HANG: "1", SILENCE: "1" }).code).toBe(0);
    expect(calls().match(/STEP=need/g)).toHaveLength(2);
    expect(performance.now() - t0).toBeLessThan(15_000);
  }, 20_000);

  test("a step that fails by itself is not tried again", () => {
    expect(run(shot(), { RENDER_EXIT: "3" }).code).not.toBe(0);
    expect(calls().match(/STEP=render/g)).toHaveLength(1);
  });

  test("steps, cfg and the LoRA can be set for a trial, and are the measured ones otherwise", () => {
    const settings = () => Bun.spawnSync(["tar", "xzOf", at("job.tgz"), "./settings"]).stdout.toString();
    run(shot());
    expect(settings()).toBe("4 1 1\n");
    run(shot(), { STEPS: "20", CFG: "5", LORA: "0" });
    expect(settings()).toBe("20 5 0\n");
    expect(run(shot(), { STEPS: "many" }).err).toContain("STEPS");
  });

  test("bad input is refused before a session is started", () => {
    expect(run(shot("480x830")).err).toContain("multiples of 16");
    expect(run(shot("big")).code).not.toBe(0);
    expect(run(shot(), { FRAMES: "16" }).err).toContain("4n+1");
    expect(run(shot(), { FRAMES: "33" }).err).toContain("17 frames");
    expect(calls()).toBe("");
  });

  test("when the account gives one GPU, the brain gives it up: the Mac can answer, and cannot paint as fast", () => {
    writeFileSync(at("brain"), "");
    expect(run(shot()).code).toBe(0);
    expect(calls()).toContain("stop -s brain");
    expect(calls().match(/new -s avs/g)).toHaveLength(2);
  });

  test("no GPU at all fails at once and says so", () => {
    writeFileSync(at("colab"), FAKE.replace('touch "$VM/alive" ;;', "exit 1 ;;"));
    const r = run(shot());
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("no T4");
    expect(calls().match(/new -s avs/g)).toHaveLength(1);
  });

  test("--stop stops the session", () => {
    run(shot());
    expect(run(["--stop"]).code).toBe(0);
    expect(existsSync(at("alive"))).toBe(false);
  });
});
