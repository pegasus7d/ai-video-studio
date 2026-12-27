import { beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The VM's half of run.sh: what it does not do twice, and what it says of a job that fails. */
let vm: string;
const at = (f: string) => join(vm, f);
const step = (STEP: string, env: Record<string, string> = {}) => Bun.spawnSync(["python3", resolve("scripts/colab/remote.py")], {
  env: { ...process.env, STEP, KEY: "k", AVS_COLAB_ROOT: vm, IDLE_MIN: "0" , TBE_RUNTIME_ADDR: "127.0.0.1:1", ...env },
});
/** A job that needs its weight and the binary, counts its runs, and fails while `broken` is there. */
const RUN = (vm: string) => `cat m/weight bin/sd-cli in/prompt.txt > "$OUT/out.mp4" && printf x >> "${vm}/paints"; echo "CUDA out of memory" > "$OUT/out.log"; [ ! -f "${vm}/broken" ]`;
const send = (prompt: string) => {
  mkdirSync(at("sent/in"), { recursive: true });
  writeFileSync(at("sent/in/prompt.txt"), prompt);
  writeFileSync(at("sent/prepare.sh"), `[ -f m/weight ] || { printf x >> "${vm}/fetches"; echo weight > m/weight; }`);
  writeFileSync(at("sent/run.sh"), RUN(vm));
  Bun.spawnSync(["tar", "czf", at("job.tgz"), "-C", at("sent"), "."]);
};
const made = (prompt: string) => { send(prompt); step("prepare"); return step("job"); };
const count = (f: string) => (existsSync(at(f)) ? readFileSync(at(f), "utf8").length : 0);

beforeEach(() => {
  vm = mkdtempSync(join(tmpdir(), "colab-vm-"));
  mkdirSync(at("bin"));
  writeFileSync(at("bin/sd-cli"), "binary\n");
});

describe("the VM's half of a job", () => {
  test("runs beside the weights and the binary, and hands back what it left in $OUT", () => {
    expect(made("an eagle").exitCode).toBe(0);
    expect(Bun.spawnSync(["tar", "xzOf", at("got.tgz"), "./out.mp4"]).stdout.toString()).toBe("weight\nbinary\nan eagle");
  });

  test("a job it has done is handed back, not done again; another prompt is another job; the weights come once", () => {
    made("an eagle");
    expect(made("an eagle").exitCode).toBe(0);
    expect(count("paints")).toBe(1);
    made("an owl");
    expect(count("paints")).toBe(2);
    expect(count("fetches")).toBe(1);
  });

  describe("sd-cli from the official release", () => {
    /** A release whose sd-cli says `says`, as the VM would fetch it. */
    const release = (body: string) => {
      rmSync(at("bin"), { recursive: true });
      mkdirSync(at("zip"));
      writeFileSync(at("zip/sd-cli"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      Bun.spawnSync(["zip", "-qj", at("sd.zip"), at("zip/sd-cli")]);
      const sha = new Bun.CryptoHasher("sha256").update(readFileSync(at("sd.zip"))).digest("hex");
      send("an eagle");
      return { AVS_SDCPP_URL: `file://${at("sd.zip")}`, AVS_SDCPP_SHA: sha };
    };

    test("is fetched while the weights are, and the job finds it", () => {
      const r = step("prepare", release("echo commit f59e0ce"));
      expect(r.exitCode).toBe(0);
      expect(r.stdout.toString()).not.toContain("NEED_BINARY");
      step("job");
      expect(count("paints")).toBe(1); // it reads bin/sd-cli
      expect(count("fetches")).toBe(1);
    });

    test("one that does not run, or is not the pinned file, is taken away and the Mac's is asked for", () => {
      const env = release("exit 1");
      for (const e of [env, { ...env, AVS_SDCPP_SHA: "0" }]) {
        const r = step("prepare", e);
        expect(r.exitCode).toBe(0);
        expect(r.stdout.toString()).toContain("NEED_BINARY");
        expect(existsSync(at("bin/sd-cli"))).toBe(false);
        rmSync(at("m/sdcpp.zip"), { force: true });
      }
      expect(count("fetches")).toBe(1); // the weights are there all the same
    });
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

  test("a failed job says so with its log, and is done again when asked again", () => {
    writeFileSync(at("broken"), "");
    const r = made("an eagle");
    expect(r.exitCode).not.toBe(0);
    expect(r.stdout.toString()).toMatch(/^the job failed: CUDA out of memory/mu);
    rmSync(at("broken"));
    expect(made("an eagle").exitCode).toBe(0);
    expect(count("paints")).toBe(2);
  });

  test("a job that ends before it writes a log says how it ended, and what it said", () => {
    send("an eagle");
    step("prepare");
    writeFileSync(at("sent/run.sh"), "echo no such size >&2; exit 3");
    Bun.spawnSync(["tar", "czf", at("job.tgz"), "-C", at("sent"), "."]);
    expect(step("job").stdout.toString()).toMatch(/^the job failed: exit 3, no log: no such size/mu);
  });
});
