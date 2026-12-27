import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

setDefaultTimeout(30_000); // each test starts several processes, and the Mac may be busy

/** scripts/gpu.sh and scripts/h3.sh, with a stand-in for each backend's run.sh. */
let dir: string;
const at = (f: string) => join(dir, f);
const asked = () => (existsSync(at("asked")) ? readFileSync(at("asked"), "utf8").trim().split("\n") : []);
const backend = (name: string, body: string) => {
  mkdirSync(at(`scripts/${name}`), { recursive: true });
  writeFileSync(at(`scripts/${name}/run.sh`), `#!/bin/bash\necho ${name} >> ${dir}/asked; rm -rf ${dir}/job; cp -R "$1" ${dir}/job; mkdir -p "$2"; ${body}\n`);
  chmodSync(at(`scripts/${name}/run.sh`), 0o755);
};
const run = (script: string, args: string[], env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(["bash", at(`scripts/${script}`), ...args], { env: { ...process.env, BACKENDS: "", ...env } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const film = 'echo film > "$2/out.mp4"';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gpu-"));
  for (const f of ["gpu.sh", "h3.sh", "h3"]) cpSync(resolve("scripts", f), at(`scripts/${f}`), { recursive: true });
  for (const b of ["modal", "kaggle", "colab", "mac"]) backend(b, film);
  mkdirSync(at("shot"));
  for (const f of ["ref-1.png", "ref-2.png", "ref-10.png"]) writeFileSync(at(`shot/${f}`), f);
  writeFileSync(at("shot/prompt.txt"), "a girl jumps");
  writeFileSync(at("shot/size"), "352 608 175"); // no newline, as the studio writes it: `read` then says 1 (run_my4z1of7)
});

describe("a job takes the first backend with a GPU", () => {
  test("Colab, then the Mac, each once; Modal and Kaggle only when BACKENDS names them", () => {
    for (const b of ["modal", "kaggle", "colab", "mac"]) backend(b, "exit 75");
    expect(run("gpu.sh", [at("shot"), at("got")]).code).toBe(75);
    expect(asked()).toEqual(["colab", "mac"]);
    writeFileSync(at("asked"), "");
    run("gpu.sh", [at("shot"), at("got")], { BACKENDS: "modal colab" });
    expect(asked().filter(Boolean)).toEqual(["modal", "colab"]);
  });

  test("the first that does it is the last asked", () => {
    expect(run("gpu.sh", [at("shot"), at("got")]).code).toBe(0);
    expect(asked()).toEqual(["colab"]);
  });

  test("a job that fails by itself is not paid for again elsewhere", () => {
    backend("colab", "echo 'out of memory' >&2; exit 1");
    const r = run("gpu.sh", [at("shot"), at("got")]);
    expect(r.code).toBe(1);
    expect(asked()).toEqual(["colab"]);
  });

  test("a backend that is not built is passed by", () => {
    Bun.spawnSync(["rm", at("scripts/colab/run.sh")]);
    expect(run("gpu.sh", [at("shot"), at("got")]).code).toBe(0);
    expect(asked()).toEqual(["mac"]);
  });
});

describe("an H3 shot", () => {
  test("goes as a job, and its film comes back", () => {
    const r = run("h3.sh", [at("shot"), at("films/a.mp4")]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(readFileSync(at("films/a.mp4"), "utf8")).toBe("film\n");
    expect(readdirSync(at("job"))).toEqual(expect.arrayContaining(["prepare.sh", "run.sh", "in"]));
  });

  test("sizes H3 cannot paint are refused before a machine is asked", () => {
    for (const size of ["350 608 175", "352 608 170", "352 608"]) {
      writeFileSync(at("shot/size"), size);
      expect(run("h3.sh", [at("shot"), at("a.mp4")]).code).toBe(1);
    }
    expect(asked()).toEqual([]);
  });

  /** The arguments sd-cli gets on the machine, for the shot as it is now. */
  const painted = () => {
    run("h3.sh", [at("shot"), at("a.mp4")]);
    mkdirSync(at("job/bin"), { recursive: true });
    mkdirSync(at("job/m"), { recursive: true });
    mkdirSync(at("path"), { recursive: true });
    const script = (f: string, body: string) => { writeFileSync(at(f), `#!/bin/bash\n${body}\n`); chmodSync(at(f), 0o755); };
    script("job/bin/sd-cli", `printf '%s\\n' "$@" > ${dir}/args`);
    script("path/ffmpeg", 'echo film > "${@: -1}"');
    script("path/nvidia-smi", "echo 9000");
    const r = Bun.spawnSync(["bash", "run.sh"], { cwd: at("job"), env: { ...process.env, PATH: `${at("path")}:${process.env["PATH"] ?? ""}`, OUT: at("job") } });
    expect(r.exitCode).toBe(0);
    return readFileSync(at("args"), "utf8").trim().split("\n");
  };

  test("is painted by full H3 with its 8-step LoRA, the references in number order", () => {
    const args = painted();
    expect(args.filter((_a, i) => args[i - 1] === "-r")).toEqual(["in/ref-1.png", "in/ref-2.png", "in/ref-10.png"]);
    expect(args.join(" ")).toMatch(/ref2va_pruned-Q4_K_M\.gguf .*-p a girl jumps <lora:minimax_h3_ref2v_turbo_8step_v1\.1_768p_comfyui_bf16:1> .*--lora-model-dir m --flow-shift 6 --sigmas 1,0\.976744,.*,0 -W 352 -H 608 --fps 24 --video-frames 175/);
  });

  test("is painted by HyperFlow Flash when the shot asks for it, and by no unknown model", () => {
    writeFileSync(at("shot/model"), "flash\n");
    expect(painted().join(" ")).toMatch(/hyperflow_flash_14b-Q4_K_M\.gguf .*-p a girl jumps -r .*--sigmas hyperflow-h3-flash-6 -W 352/);
    writeFileSync(at("shot/model"), "sora");
    expect(run("h3.sh", [at("shot"), at("a.mp4")]).err).toContain("sora");
  });

  test("a line's recording is given to it as the audio reference; a shot without one has none", () => {
    expect(painted()).not.toContain("--ref-audio");
    writeFileSync(at("shot/voice.wav"), "a voice");
    const args = painted();
    expect(args[args.indexOf("--ref-audio") + 1]).toBe("in/voice.wav");
    expect(readFileSync(at("job/in/voice.wav"), "utf8")).toBe("a voice");
  });

  /** A clip of `frames` pictures, each brighter than the last, with or without sound. */
  const clip = (frames: number, sound = true) => {
    const r = Bun.spawnSync(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", `color=black:s=352x608:r=24,geq=lum='16+N*5':cb=128:cr=128`,
      ...(sound ? ["-f", "lavfi", "-i", `sine=r=32000:d=${frames / 24}`, "-c:a", "aac"] : []), "-frames:v", String(frames), "-c:v", "libx264", "-qp", "0", at("shot/from.mp4")]);
    expect(r.exitCode).toBe(0);
  };

  test("goes on from a clip: its last 22 frames and their sound are pinned to the start, beside the references", () => {
    clip(40);
    const args = painted();
    expect(args.join(" ")).toMatch(/^-M dgl --script continue\.dgl --dgl-input prompt=a girl jumps .*--dgl-arg width=352 --dgl-arg height=608 --dgl-arg frames=175/);
    expect(args).toContain('image_paths=["in/ref-1.png", "in/ref-2.png", "in/ref-10.png"]');
    expect(readdirSync(at("job/in/from")).length).toBe(22);
    // The 22 are the clip's last: the last of them is the clip's own last frame.
    const luma = (f: string, pick: string) => Bun.spawnSync(["ffmpeg", "-v", "error", "-i", f, "-vf", `${pick}scale=1:1,format=gray`, "-frames:v", "1", "-f", "rawvideo", "-"]).stdout[0] ?? -99;
    expect(Math.abs(luma(at("job/in/from/22.png"), "") - luma(at("shot/from.mp4"), "select=eq(n\\,39),"))).toBeLessThanOrEqual(2);
    expect(Math.abs(luma(at("job/in/from/01.png"), "") - luma(at("shot/from.mp4"), "select=eq(n\\,18),"))).toBeLessThanOrEqual(2);
    const wav = readFileSync(at("job/in/from.wav")).length;
    expect(Math.abs((wav - 44) / 4 / 32_000 - 22 / 24)).toBeLessThan(0.02);
    expect(existsSync(at("job/out.mp4"))).toBe(true);
  });

  test("a clip it cannot go on from is refused before a machine is asked", () => {
    clip(12);
    expect(run("h3.sh", [at("shot"), at("a.mp4")]).err).toContain("22 frames");
    clip(40, false);
    expect(run("h3.sh", [at("shot"), at("a.mp4")]).err).toContain("no sound");
    clip(40);
    writeFileSync(at("shot/model"), "flash");
    expect(run("h3.sh", [at("shot"), at("a.mp4")]).err).toContain("turbo");
    expect(asked()).toEqual([]);
  });

  test("a seed the shot asks for is the seed it gets, and 42 otherwise", () => {
    const seed = (args: string[]) => args[args.indexOf("--seed") + 1];
    expect(seed(painted())).toBe("42");
    writeFileSync(at("shot/seed"), "1007");
    expect(seed(painted())).toBe("1007");
  });
});

/** scripts/mac/run.sh, the last backend. */
describe("the Mac", () => {
  const WEIGHTS = ["qwen3vl_32b_minimax_h3-Q2_K_M.gguf", "minimax_h3_video_vae_fp16.safetensors", "minimax_h3_audio_vae_fp32.safetensors",
    "minimax_h3_ref2va_pruned-Q4_K_M.gguf", "minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors"];
  const mac = (body = 'ls bin/sd-cli m/*.gguf > "$OUT/saw"') => {
    mkdirSync(at("j"), { recursive: true });
    writeFileSync(at("j/run.sh"), body);
    const r = Bun.spawnSync(["bash", resolve("scripts/mac/run.sh"), at("j"), at("got")], { env: { ...process.env, AVS_SDCPP_BIN: at("sd-cli"), AVS_H3_DIR: at("h3"), AVS_HEAVY_LOCK: at("lock") } });
    return { code: r.exitCode, err: r.stderr.toString() };
  };

  test("cannot take a job without sd-cli or a weight, and says which", () => {
    expect(mac()).toMatchObject({ code: 75 });
    writeFileSync(at("sd-cli"), "");
    chmodSync(at("sd-cli"), 0o755);
    const r = mac();
    expect(r.code).toBe(75);
    expect(r.err).toContain(WEIGHTS[0]!);
  });

  test("runs the job beside the weights, and lets the lock go, whether or not it works", () => {
    writeFileSync(at("sd-cli"), "");
    chmodSync(at("sd-cli"), 0o755);
    mkdirSync(at("h3/m"), { recursive: true });
    for (const w of WEIGHTS) writeFileSync(at(`h3/m/${w}`), "");
    expect(mac(`[ -d ${dir}/lock ] && ls bin/sd-cli m/*.gguf > "$OUT/saw"`).code).toBe(0);
    expect(readFileSync(at("got/saw"), "utf8")).toContain("bin/sd-cli");
    expect(mac("exit 3").code).toBe(3);
    expect(existsSync(at("lock"))).toBe(false);
  });
});
