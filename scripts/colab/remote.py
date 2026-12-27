"""The Colab VM's half of run.sh (need, prepare, binary, job) and brain.sh (brain): one STEP per `colab exec`."""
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
# stable-diffusion.cpp with MiniMax H3: the official build for Ubuntu 24.04 and CUDA 12, its libraries included, and the
# same commit to build when neither that nor the binary from the Mac runs here.
COMMIT = "f59e0ce23af831ceae58de19a8b96ef4ae48ed46"
RELEASE = os.environ.get("AVS_SDCPP_URL", "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1338-f59e0ce/"
                         "sd-master-f59e0ce-bin-Linux-Ubuntu-24.04-x86_64-cuda12.zip")
RELEASE_SHA = os.environ.get("AVS_SDCPP_SHA", "820db8bc223a38f1aff9b7a6778eba87bfaa0f2f824ab0674d1137acf6e6e67b")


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


def runs():
    r = subprocess.run([BIN, "--version"], capture_output=True, text=True) if os.path.exists(BIN) else None
    print("no sd-cli yet" if r is None else (r.stdout + r.stderr).strip()[-600:], flush=True)
    return r is not None and r.returncode == 0


def release():
    """Fetches the official sd-cli, or leaves none, and then the Mac sends its own."""
    if os.path.exists(BIN):
        return
    try:
        print(fetch("sdcpp.zip", RELEASE, RELEASE_SHA), flush=True)
        t0 = time.time()
        subprocess.run(["unzip", "-oq", f"{ROOT}/m/sdcpp.zip", "-d", f"{ROOT}/bin"], check=True)
        print(f"unpacked in {time.time() - t0:.0f} s", flush=True)
        # Without its CUDA half it would run all the same, on the CPU, for hours.
        gpu = f"{ROOT}/bin/libggml-cuda.so"
        if os.path.exists(gpu) and "not found" in subprocess.run(["ldd", gpu], capture_output=True, text=True).stdout:
            raise RuntimeError("its CUDA libraries are not all there")
        if not runs():
            raise RuntimeError("it does not run here")
    except (OSError, RuntimeError, subprocess.CalledProcessError) as e:
        print(f"no official sd-cli: {e}", flush=True)
        shutil.rmtree(f"{ROOT}/bin", ignore_errors=True)
        os.makedirs(f"{ROOT}/bin")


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


def unpacked():
    """The job as it was sent, beside the binary and the weights, which outlive it."""
    job = f"{ROOT}/job"
    shutil.rmtree(job, ignore_errors=True)
    os.makedirs(job)
    subprocess.run(["tar", "xzf", f"{ROOT}/job.tgz", "-C", job], check=True)
    for d in ("bin", "m"):
        os.makedirs(f"{ROOT}/{d}", exist_ok=True)
        os.symlink(f"{ROOT}/{d}", f"{job}/{d}")
    return job


def prepare():
    if not os.path.exists(f"{ROOT}/watching"):  # a session nobody uses gives itself back
        open(f"{ROOT}/watching", "w").close()
        open(f"{ROOT}/ollama.log", "a").close()
        watch(lambda *a, **k: subprocess.Popen(*a, start_new_session=True, **k))
    job = unpacked()
    with ThreadPoolExecutor(1) as beside:
        sdcli = beside.submit(release)
        if os.path.exists(f"{job}/prepare.sh"):
            r = subprocess.run(["bash", "prepare.sh"], cwd=job, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
            print(r.stdout[-3000:], flush=True)
            r.check_returncode()
        sdcli.result()
    if not os.path.exists(BIN):
        print("NEED_BINARY", flush=True)


def key_of(job):
    """A job is the bytes it was given."""
    h = hashlib.sha256()
    for d, _, files in sorted(os.walk(job)):  # bin and m are links, which walk does not enter
        for name in sorted(files):
            with open(f"{d}/{name}", "rb") as f:
                h.update(f"{d}/{name}".encode() + hashlib.sha256(f.read()).digest())
    return h.hexdigest()[:16]


def job():
    here = unpacked()
    # The connection can drop while the VM works on: the same job asked for again is then only fetched.
    done = f"{ROOT}/done/{key_of(here)}.tgz"
    if not os.path.exists(done):
        out = f"{here}/out"
        os.makedirs(out)
        r = subprocess.run(["bash", "run.sh"], cwd=here, env={**os.environ, "OUT": out}, stderr=subprocess.PIPE, text=True, errors="replace")
        if r.returncode != 0:
            log = f"{out}/out.log"
            print("the job failed: " + (open(log, errors="replace").read()[-2000:] if os.path.exists(log) else f"exit {r.returncode}, no log: {r.stderr[-2000:]}"), flush=True)
            sys.exit(1)
        os.makedirs(os.path.dirname(done), exist_ok=True)
        subprocess.run(["tar", "czf", f"{done}.part", "-C", out, "."], check=True)
        os.rename(f"{done}.part", done)
    else:
        print("already made", flush=True)
    shutil.copy(done, f"{ROOT}/got.tgz")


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
    work = one.submit({"need": need, "prepare": prepare, "binary": binary, "job": job, "brain": brain, "watch": watch}[STEP])
    while not wait([work], timeout=15).done:
        print(f"{STEP}: {time.time() - started:.0f} s", flush=True)  # session.sh takes silence for a lost connection
    work.result()
