"""The Modal half of run.py: one step of a job, on a CPU machine (prepare) or on a GPU (paint)."""
import io
import os
import subprocess
import tarfile
import time

import modal

GPU = os.environ.get("GPU") or "L4"
TIMEOUT = int(os.environ.get("TIMEOUT") or 2400)
ROOT = os.environ.get("AVS_MODAL_ROOT", "/root/box")  # the test points these at folders
WEIGHTS = os.environ.get("AVS_MODAL_VOLUME", "/weights")
HERE = os.path.dirname(os.path.abspath(__file__))
TGZ = os.environ.get("AVS_COLAB_TGZ") or f"{HERE}/../../models/colab/sdcpp-cuda-t4.tgz"

# What the prebuilt sd-cli was linked with on Colab: CUDA 13, glibc 2.38 and NCCL. It holds PTX for compute 7.5 beside
# the T4's own code, which the driver compiles for a newer card at first use; that is kept with the weights.
image = (
    modal.Image.from_registry("nvidia/cuda:13.0.3-runtime-ubuntu24.04", add_python="3.12")
    .apt_install("curl", "ffmpeg", "libgomp1", "perl")  # NCCL is in the base image, held: asking for it fails. perl: for shasum, in ../h3/prepare.sh
    .env({"CUDA_CACHE_PATH": f"{WEIGHTS}/.cuda", "CUDA_CACHE_MAXSIZE": str(4 << 30)})
    .add_local_file(TGZ, "/sd.tgz")
)
volume = modal.Volume.from_name("avs-weights", create_if_missing=True, version=2)
app = modal.App("avs")
CPU, MEMORY = 4, 32  # cores, GiB. H3's weights take 30 GB, and are held in memory between the phases


def step(script, job):
    t0 = time.time()
    os.makedirs(f"{ROOT}/out", exist_ok=True)
    if not os.path.islink(f"{ROOT}/m"):
        os.symlink(WEIGHTS, f"{ROOT}/m")
    subprocess.run(["tar", "xz", "-C", ROOT], input=job, check=True)
    subprocess.run(["tar", "xzf", "/sd.tgz" if os.path.exists("/sd.tgz") else TGZ, "-C", ROOT, "bin/sd-cli"], check=True)
    r = subprocess.run(["bash", script], cwd=ROOT, env={**os.environ, "OUT": f"{ROOT}/out"},
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    volume.commit()
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w") as t:
        t.add(f"{ROOT}/out", ".")
    return {"code": r.returncode, "log": r.stdout[-6000:], "out": out.getvalue(), "seconds": round(time.time() - t0, 1)}


@app.function(image=image, volumes={WEIGHTS: volume}, cpu=2, memory=4096, timeout=1800, max_containers=1)
def prepare(job, started):
    started.put("up")
    return step("prepare.sh", job)


@app.function(image=image, volumes={WEIGHTS: volume}, gpu=GPU, cpu=CPU, memory=MEMORY * 1024, timeout=TIMEOUT, max_containers=1)
def paint(job, started):
    started.put("up")
    return step("run.sh", job)
