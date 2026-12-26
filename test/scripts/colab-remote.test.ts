import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The VM's half of repaint.sh, with stand-ins for sd-cli and ffmpeg: what it does not do twice. */
let vm: string;
const at = (f: string) => join(vm, f);
const script = (f: string, body: string) => { writeFileSync(at(f), `#!/bin/bash\n${body}\n`); chmodSync(at(f), 0o755); };
const render = (prompt: string) => {
  mkdirSync(at("in/control"), { recursive: true });
  for (const [f, text] of [["prompt.txt", prompt], ["size", "480 832 1"], ["reference.png", "r"], ["control/0000.png", "c"]] as const) writeFileSync(at(`in/${f}`), text);
  Bun.spawnSync(["tar", "czf", at("job.tgz"), "-C", at("in"), "."]);
  return Bun.spawnSync(["python3", resolve("scripts/colab/remote.py")], {
    env: { ...process.env, PATH: `${vm}:${process.env["PATH"] ?? ""}`, STEP: "render", KEY: "k", AVS_COLAB_ROOT: vm },
  }).exitCode;
};
const paints = () => (existsSync(at("paints")) ? readFileSync(at("paints"), "utf8").length : 0);

beforeEach(() => {
  vm = mkdtempSync(join(tmpdir(), "colab-vm-"));
  mkdirSync(at("bin"));
  script("bin/sd-cli", `printf x >> "${vm}/paints"; [ ! -f "${vm}/broken" ]`);
  script("ffmpeg", `echo film > "\${@: -1}"`);
});

describe("the VM's half of the repaint", () => {
  test("a shot it has painted is handed back, not painted again", () => {
    expect(render("an eagle")).toBe(0);
    expect(render("an eagle")).toBe(0);
    expect(paints()).toBe(1);
    expect(readFileSync(at("job/out.mp4"), "utf8")).toBe("film\n");
  });

  test("another prompt is another shot", () => {
    render("an eagle");
    render("an owl");
    expect(paints()).toBe(2);
  });

  test("a repaint stops the brain that holds the T4, by its own pid and no other process", async () => {
    const brain = Bun.spawn(["sleep", "30"]);
    const other = Bun.spawn(["sleep", "30"]);
    writeFileSync(at("ollama.pid"), String(brain.pid));
    expect(render("an eagle")).toBe(0);
    await brain.exited;
    expect(brain.signalCode).toBe("SIGTERM");
    expect(other.killed).toBe(false);
    expect(other.exitCode).toBeNull();
    other.kill();
    expect(existsSync(at("ollama.pid"))).toBe(false);
  });

  test("a failed shot is painted again", () => {
    writeFileSync(at("broken"), "");
    expect(render("an eagle")).not.toBe(0);
    Bun.spawnSync(["rm", at("broken")]);
    expect(render("an eagle")).toBe(0);
    expect(paints()).toBe(2);
  });
});
