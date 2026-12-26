"""The Kaggle kernel's half of run.sh: unpacks sd-cli and one job into a folder, runs the job's run.sh there, and
leaves what it put in $OUT, and timings.json, to be downloaded."""
import glob
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request

JOB = "@JOB@"
INPUT = os.environ.get("AVS_KAGGLE_INPUT", "/kaggle/input")  # the test points these at folders
ROOT = os.environ.get("AVS_KAGGLE_ROOT", "/kaggle/tmp/avs")  # not in the output, which holds 20 GB
OUT = os.environ.get("AVS_KAGGLE_OUT", "/kaggle/working")
HF = os.environ.get("AVS_KAGGLE_PING", "https://huggingface.co")


def attached(name):
    found = glob.glob(f"{INPUT}/**/{name}", recursive=True)
    return found[0] if found else sys.exit(f"{name} is not among the inputs: {glob.glob(f'{INPUT}/**', recursive=True)[:20]}")


t0 = time.time()
smi = ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"]
gpu = subprocess.run(smi, capture_output=True, text=True) if shutil.which(smi[0]) else None
# Kaggle takes the kernel, says nothing and gives neither when the account's phone number is not verified.
refused = [] if gpu and gpu.returncode == 0 and gpu.stdout.strip() else ["NO_GPU: the kernel was given no GPU"]
try:
    urllib.request.urlopen(HF, timeout=20)
except OSError as e:
    refused.append(f"NO_INTERNET: {e}")
if refused:
    sys.exit("; ".join(refused) + " (is the phone number verified at kaggle.com/settings?)")
os.makedirs(ROOT, exist_ok=True)
os.makedirs(OUT, exist_ok=True)
said = {"gpus": gpu.stdout.strip().split("\n"), "cpus": os.cpu_count(), "disk_free_gb": round(shutil.disk_usage(ROOT).free / 1e9)}
if os.path.exists("/proc/meminfo"):
    said["ram_gb"] = round(int(open("/proc/meminfo").readline().split()[1]) / 1e6)
print(said, flush=True)
if not JOB:  # run.sh --check
    sys.exit(0)
for f in (attached("sdcpp.bin"), attached(JOB)):
    subprocess.run(["tar", "xzf", f, "-C", ROOT], check=True)
said["unpacked"] = round(time.time() - t0)
os.makedirs(f"{ROOT}/m", exist_ok=True)
code = 0
for step in [s for s in ("prepare.sh", "run.sh") if os.path.exists(f"{ROOT}/{s}")]:
    code = code or subprocess.run(["bash", step], cwd=ROOT, env={**os.environ, "OUT": OUT}).returncode
    said[step] = round(time.time() - t0)
said["total"] = round(time.time() - t0)
with open(f"{OUT}/timings.json", "w") as f:
    json.dump(said, f)
print(said, flush=True)
sys.exit(code)
