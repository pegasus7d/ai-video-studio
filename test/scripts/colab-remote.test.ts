import { beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The VM's half of repaint.sh, with stand-ins for sd-cli and ffmpeg: what it does not do twice. */
let vm: string;
const at = (f: string) => join(vm, f);
const script = (f: string, body: string) => { writeFileSync(at(f), `#!/bin/bash\n${body}\n`); chmodSync(at(f), 0o755); };
const render = (prompt: string, settings?: string) => {
  mkdirSync(at("in/control"), { recursive: true });
  for (const [f, text] of [["prompt.txt", prompt], ["size", "480 832 1"], ["reference.png", "r"], ["control/0000.png", "c"]] as const) writeFileSync(at(`in/${f}`), text);
  if (settings !== undefined) writeFileSync(at("in/settings"), settings);
  Bun.spawnSync(["tar", "czf", at("job.tgz"), "-C", at("in"), "."]);
  return Bun.spawnSync(["python3", resolve("scripts/colab/remote.py")], {
    env: { ...process.env, PATH: `${vm}:${process.env["PATH"] ?? ""}`, STEP: "render", KEY: "k", AVS_COLAB_ROOT: vm },
  }).exitCode;
};
const paints = () => (existsSync(at("paints")) ? readFileSync(at("paints"), "utf8").length : 0);

beforeEach(() => {
  vm = mkdtempSync(join(tmpdir(), "colab-vm-"));
  mkdirSync(at("bin"));
  script("bin/sd-cli", `printf x >> "${vm}/paints"; echo "$*" > "${vm}/args"; [ ! -f "${vm}/broken" ]`);
  script("ffmpeg", `echo film > "\${@: -1}"`);
});

describe("the VM's half of the repaint", () => {
  test("a shot it has painted is handed back, not painted again", () => {
    expect(render("an eagle")).toBe(0);
    expect(render("an eagle")).toBe(0);
    expect(paints()).toBe(1);
    expect(readFileSync(at("job/out.mp4"), "utf8")).toBe("film\n");
  });

  test("a trial without the LoRA leaves its tag out, and is another shot than the same prompt with it", () => {
    render("an eagle");
    expect(readFileSync(at("args"), "utf8")).toMatch(/an eagle <lora:self_forcing.*--cfg-scale 1 .*--steps 4 /);
    render("an eagle", "20 5 0\n");
    expect(readFileSync(at("args"), "utf8")).toMatch(/-p an eagle --lora.*--cfg-scale 5 .*--steps 20 /);
    expect(paints()).toBe(2);
  });

  test("another prompt is another shot", () => {
    render("an eagle");
    render("an owl");
    expect(paints()).toBe(2);
  });

  test("an idle brain gives its VM back; one that is asked something does not", async () => {
    let ended = 0;
    const colab = Bun.serve({ port: 0, fetch: (r) => { if (r.method === "POST" && new URL(r.url).pathname === "/unassign") ended++; return new Response(); } });
    writeFileSync(at("ollama.log"), '[GIN] | GET "/api/ps"\n');
    const watch = Bun.spawn(["python3", resolve("scripts/colab/remote.py")], {
      env: { ...process.env, PATH: `${vm}:${process.env["PATH"] ?? ""}`, STEP: "watch", KEY: "k", IDLE_MIN: "0.05", AVS_COLAB_ROOT: vm, TBE_RUNTIME_ADDR: `127.0.0.1:${colab.port}` },
    });
    for (let i = 0; i < 5; i++) { await Bun.sleep(1000); appendFileSync(at("ollama.log"), '[GIN] | POST "/api/chat"\n'); }
    expect(ended).toBe(0);
    for (let i = 0; i < 8 && ended === 0; i++) { appendFileSync(at("ollama.log"), '[GIN] | GET "/api/ps"\n'); await Bun.sleep(1000); }
    expect(ended).toBe(1);
    expect(await watch.exited).toBe(0);
    void colab.stop(true);
  }, 20_000);

  test("a failed shot is painted again", () => {
    writeFileSync(at("broken"), "");
    expect(render("an eagle")).not.toBe(0);
    Bun.spawnSync(["rm", at("broken")]);
    expect(render("an eagle")).toBe(0);
    expect(paints()).toBe(2);
  });
});
