"""The Colab VM's half of repaint.sh (need, models, binary, render) and brain.sh (brain): one STEP per `colab exec`."""
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, wait

ROOT = os.environ.get("AVS_COLAB_ROOT", "/content")  # the test points it at a folder
BIN = f"{ROOT}/bin/sd-cli"
HF = "https://huggingface.co"
# The files of scripts/fetch-vace.sh and scripts/fetch-wan-gguf.sh, at the same revisions.
MODELS = {
    "vace.safetensors": (
        f"{HF}/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/ddc3310a3aea914622253a6ef0f14b114ef62f3d/split_files/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors",
        "640ccc0577e6a5d4bb15cd91b11b699ef914fc55f126c5a1c544e152130784f2"),
    "umt5.gguf": (
        f"{HF}/city96/umt5-xxl-encoder-gguf/resolve/b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7/umt5-xxl-encoder-Q4_K_M.gguf",
        "17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40"),
    "taew2_1.safetensors": (
        "https://raw.githubusercontent.com/madebyollin/taehv/9055eee0391548d1787938d040a161cbe396bf98/safetensors/taew2_1.safetensors",
        "04766eac0221b5390b985ae3fdcca652cbb4b1e8b82b28ea7ff89dfad1b1a93f"),
    "loras/self_forcing_dmd_1_3B_r32.safetensors": (
        f"{HF}/Kijai/WanVideo_comfy/resolve/8260d429d19fd7a72304cad059160b95d843913f/LoRAs/Wan2_1_self_forcing_1_3B/Wan2_1_self_forcing_dmd_1_3B_lora_rank_32_fp16.safetensors",
        "c873cfe2f60d77d6e7fb787ce3ba728e19fbb958f21bf5d5da0ddfe7c37649db"),
}
# The commit of scripts/build-sdcpp.sh, for when the prebuilt binary does not run here.
COMMIT = "571e42fb77d84edad7a454342fd0526980a1999f"
# Wan's own negative prompt.
NEGATIVE = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"


def fetch(name, url, sha):
    path = f"{ROOT}/m/{name}"
    if os.path.exists(path):
        return f"{name}: already here"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    t0 = time.time()
    curl = subprocess.run(["curl", "-sSfL", "--retry", "3", "-C", "-", "-o", f"{path}.part", url])  # goes on from the .part
    if curl.returncode != 0:
        if curl.returncode == 22 and os.path.exists(f"{path}.part"):  # refused: perhaps nothing is left to fetch from there
            os.remove(f"{path}.part")
        raise RuntimeError(f"curl exited {curl.returncode}: {url}")
    with open(f"{path}.part", "rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != sha:
            os.remove(f"{path}.part")
            raise RuntimeError(f"sha256 mismatch: {url}")
    os.rename(f"{path}.part", path)
    return f"{name}: {os.path.getsize(path) / 1e9:.2f} GB in {time.time() - t0:.0f} s"


def models():
    with ThreadPoolExecutor(4) as pool:
        for line in pool.map(lambda name: fetch(name, *MODELS[name]), MODELS):
            print(line, flush=True)


def runs():
    r = subprocess.run([BIN, "--version"], capture_output=True, text=True) if os.path.exists(BIN) else None
    print("no sd-cli yet" if r is None else (r.stdout + r.stderr).strip()[-600:], flush=True)
    return r is not None and r.returncode == 0


def binary():
    parts = sorted(glob.glob(f"{ROOT}/sd.tgz.*"))
    if parts:
        with open(f"{ROOT}/sd.tgz", "wb") as out:
            for p in parts:
                with open(p, "rb") as f:
                    shutil.copyfileobj(f, out)
        subprocess.run(["tar", "xzf", f"{ROOT}/sd.tgz", "-C", ROOT], check=False)
    if runs():
        return
    print("the saved sd-cli does not run here; building it (this is slow)", flush=True)
    subprocess.run(f"""set -e
        rm -rf sd && git init -q sd && cd sd
        git remote add origin https://github.com/leejet/stable-diffusion.cpp
        git fetch -q --depth 1 origin {COMMIT} && git checkout -q FETCH_HEAD
        git submodule update -q --init --recursive --depth 1
        cmake -B build -DSD_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=75 -DCMAKE_BUILD_TYPE=Release > /content/build.log
        cmake --build build -j$(nproc) --target sd-cli >> /content/build.log
        mkdir -p /content/bin && cp build/bin/sd-cli /content/bin/
        tar czf /content/sdcpp-cuda-t4.tgz -C /content bin/sd-cli""", shell=True, executable="/bin/bash", cwd=ROOT, check=True)
    if not runs():
        sys.exit("the new build does not run either")
    print("REBUILT", flush=True)


def key_of(cmd, job):
    """A shot is its command and the bytes it was given."""
    h = hashlib.sha256(repr(cmd).encode())
    for path in sorted(glob.glob(f"{job}/**", recursive=True)):
        if os.path.isfile(path):
            with open(path, "rb") as f:
                h.update(path.encode() + hashlib.sha256(f.read()).digest())
    return h.hexdigest()[:16]


def render():
    job = f"{ROOT}/job"
    shutil.rmtree(job, ignore_errors=True)
    os.makedirs(job)
    subprocess.run(["tar", "xzf", f"{ROOT}/job.tgz", "-C", job], check=True)
    w, h, n = open(f"{job}/size").read().split()
    prompt = open(f"{job}/prompt.txt").read().strip()
    steps, cfg, lora = open(f"{job}/settings").read().split() if os.path.exists(f"{job}/settings") else ("4", "1", "1")
    if lora == "1":
        prompt += " <lora:self_forcing_dmd_1_3B_r32:1>"
    m = f"{ROOT}/m"
    # 33 frames at 480x832 decode whole on a T4; 65 want 18 GB. Out of memory, sd-cli tiles in time by itself,
    # and that flashes dark at each tile (docs/experiments.md, `repaint`): so above what fits, tile in space, in
    # the sizes of sidecars/vace_window.dgl.
    tiling = ["--vae-tiling", "--vae-tile-size", "384x384", "--vae-tile-overlap", "0.25"] if int(w) * int(h) * int(n) > 480 * 832 * 33 else []
    cmd = [
        BIN, "-M", "vid_gen", "--diffusion-model", f"{m}/vace.safetensors", "--tae", f"{m}/taew2_1.safetensors",
        "--t5xxl", f"{m}/umt5.gguf", "-p", prompt, "--lora-model-dir", f"{m}/loras", "-n", NEGATIVE,
        "-i", f"{job}/reference.png", "--control-video", f"{job}/control", "--vace-strength", "1.0",
        "--cfg-scale", cfg, "--sampling-method", "euler", "--steps", steps, "-W", w, "-H", h,
        "--video-frames", n, "--fps", "16", "--seed", "7", "-o", f"{job}/out.avi", *tiling,
    ]
    # The connection can drop while the VM paints on: the same shot asked for again is then only fetched.
    done = f"{ROOT}/done/{key_of(cmd, job)}.mp4"
    if os.path.exists(done):
        shutil.copy(done, f"{job}/out.mp4")
        print("already painted", flush=True)
        return
    t0 = time.time()
    with open(f"{job}/sd.log", "w") as log:
        code = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT).returncode
    if code != 0:
        sys.exit(f"sd-cli exited {code}:\n" + open(f"{job}/sd.log").read()[-2000:])
    if "retrying with temporal tiling" in open(f"{job}/sd.log").read():
        sys.exit("the T4 ran out of memory and the film flashes: paint fewer frames, or a smaller size")
    print(f"sd-cli: {time.time() - t0:.0f} s", flush=True)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", f"{job}/out.avi", "-c:v", "libx264", "-crf", "12",
                    "-pix_fmt", "yuv420p", f"{job}/out.mp4"], check=True)
    os.makedirs(os.path.dirname(done), exist_ok=True)
    shutil.copy(f"{job}/out.mp4", f"{done}.part")
    os.rename(f"{done}.part", done)


def need():
    """Says whether sd-cli has to be sent, and which of its parts an interrupted run already sent."""
    if os.path.exists(BIN):
        return
    print("NEED_BINARY")
    for part in glob.glob(f"{ROOT}/sd.tgz*"):
        if part.startswith(f"{ROOT}/sd.tgz.{os.environ['KEY']}."):
            print(os.path.basename(part))
        else:  # another archive's, and it would spoil the join
            os.remove(part)


BRAIN = "http://127.0.0.1:11434"
BRAIN_NAME = "qwen3.5-35b-a3b:latest"
BRAIN_HF = "hf.co/unsloth/Qwen3.5-35B-A3B-GGUF:UD-IQ4_XS"
BRAIN_SHA = "745def087c9ec34d12a94eb9b31eb52dba958b36def510b7e8f6f2e6bf1be123"


def ask(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(f"{BRAIN}{path}", data) as res:
            return json.loads(res.read() or "{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"ollama {path} {e.code}: {e.read().decode()[:500]}") from e


# Runs beside the server, on the VM, so that it works while the Mac sleeps. An answer is a POST in the log (the
# studio's health check is a GET), and one that is still being written shows as a busy GPU.
WATCH = """
import os, shutil, subprocess, time, urllib.request
limit, seen, last = float(os.environ["IDLE_MIN"]) * 60, -1, time.time()
while time.time() - last < limit:
    asked = open(os.environ["LOG"]).read().count("POST")
    busy = shutil.which("nvidia-smi") and subprocess.run(["nvidia-smi", "--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True).stdout.strip() not in ("", "0")
    if asked != seen or busy:
        seen, last = asked, time.time()
    time.sleep(min(15, limit / 10))
urllib.request.urlopen(urllib.request.Request(f"http://{os.environ['TBE_RUNTIME_ADDR']}/unassign", method="POST"))
"""


def watch(run=subprocess.run):
    run([sys.executable, "-c", WATCH], env={**os.environ, "LOG": f"{ROOT}/ollama.log"})


def serve():
    try:
        return ask("/api/version")
    except OSError:
        pass
    env = {**os.environ, "OLLAMA_MODELS": f"{ROOT}/ollama", "OLLAMA_MAX_LOADED_MODELS": "1", "OLLAMA_NUM_PARALLEL": "1"}
    with open(f"{ROOT}/ollama.log", "w") as log:
        subprocess.Popen([f"{ROOT}/bin/ollama", "serve"], env=env, stdout=log, stderr=log, start_new_session=True)
    watch(lambda *a, **k: subprocess.Popen(*a, start_new_session=True, **k))
    for _ in range(60):
        time.sleep(1)
        try:
            return ask("/api/version")
        except OSError:
            continue
    raise RuntimeError("ollama did not start:\n" + open(f"{ROOT}/ollama.log").read()[-1500:])


def install():
    if not os.path.exists(f"{ROOT}/bin/ollama"):
        print(fetch("ollama.tar.zst", "https://github.com/ollama/ollama/releases/download/v0.31.1/ollama-linux-amd64.tar.zst",
                    "d297381efc136451f6fabb9dd644a67f70fe51c16815a0c4a95ff0e327a3afb4"), flush=True)
        if shutil.which("zstd") is None:
            subprocess.run("apt-get -qq update && apt-get -qq install -y zstd", shell=True, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(["tar", "--zstd", "-xf", f"{ROOT}/m/ollama.tar.zst", "-C", ROOT], check=True)


def brain():
    install()
    serve()
    t0 = time.time()
    if BRAIN_NAME not in [m["name"] for m in ask("/api/tags")["models"]]:
        # Ollama's own download: made from a GGUF file instead, it writes all 17 GB again (6 minutes, measured).
        ask("/api/pull", {"model": BRAIN_HF, "stream": False})
        if not os.path.exists(f"{ROOT}/ollama/blobs/sha256-{BRAIN_SHA}"):
            raise RuntimeError(f"{BRAIN_HF} is no longer the file that was measured")
        ask("/api/copy", {"source": BRAIN_HF, "destination": BRAIN_NAME})
        print(f"17.5 GB pulled in {time.time() - t0:.0f} s", flush=True)
    t0 = time.time()
    # The window every studio call asks for (NUM_CTX in src/shared/ollama.ts): another one would load it again.
    ask("/api/chat", {"model": BRAIN_NAME, "messages": [], "stream": False, "keep_alive": -1, "options": {"num_ctx": 16384}})
    print(f"loaded in {time.time() - t0:.0f} s", flush=True)
    print("\n".join(line.strip()[-200:] for line in open(f"{ROOT}/ollama.log") if "offloaded" in line), flush=True)


STEP = os.environ["STEP"]
with ThreadPoolExecutor(1) as one:
    started = time.time()
    work = one.submit({"need": need, "models": models, "binary": binary, "render": render, "brain": brain, "watch": watch}[STEP])
    while not wait([work], timeout=15).done:
        print(f"{STEP}: {time.time() - started:.0f} s", flush=True)  # repaint.sh takes silence for a lost connection
    work.result()
