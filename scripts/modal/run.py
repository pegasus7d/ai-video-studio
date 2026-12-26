"""This Mac's half of a job on Modal: the spend guard, the calls, and the files that come back. Run by run.sh."""
import datetime
import fcntl
import io
import json
import os
import queue
import subprocess
import sys
import tarfile
import time
import uuid

# Modal's list prices a second, read on 2026-12-27 (modal.com/pricing): a card, a core, a GiB of memory.
CARDS = {"T4": 0.000150, "L4": 0.000206, "A10": 0.000275, "A100-40GB": 0.000608, "A100-80GB": 0.000747, "H100": 0.001192}
CORE, GIB = 0.0000131, 0.00000222
LIMIT = 25.0
CONFIG = os.path.expanduser("~/.config/avs")
LEDGER = os.environ.get("AVS_MODAL_LEDGER") or f"{CONFIG}/modal-spend.jsonl"
TOKEN = os.environ.get("AVS_MODAL_TOKEN") or os.path.expanduser("~/.modal.toml")
QUEUE = float(os.environ.get("QUEUE") or 180)


def leave(code, why):
    print(f"Modal: {why}", file=sys.stderr)
    sys.exit(code)


def none(why):
    leave(75, why)


def entries(f):
    f.seek(0)
    try:
        return {e["id"]: e for e in map(json.loads, f.read().splitlines())}  # a job's later line corrects its first
    except (ValueError, KeyError, TypeError) as e:
        leave(1, f"cannot read what was spent, so nothing runs: {LEDGER}: {e}")


def write(f, job, usd):
    f.seek(0, 2)
    f.write(json.dumps({"id": job, "at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "gpu": GPU, "usd": round(usd, 4)}) + "\n")
    f.flush()


def reserve(job, worst, billed):
    """Writes the job's worst case down, or refuses it. The lock is for two jobs that ask at once."""
    os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
    month = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m")
    with open(LEDGER, "a+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        ours = sum(e["usd"] for e in entries(f).values() if e["at"].startswith(month))
        spent = max(ours, billed or 0)
        if spent + worst > LIMIT:
            none(f"${spent:.2f} spent this month and this job could take ${worst:.2f}: that passes ${LIMIT:.0f}")
        write(f, job, worst)
    seen = "Modal's figure" if billed is not None else "this Mac's own list; Modal gives no figure on this plan"
    print(f"${spent:.2f} spent this month ({seen}); this job can take ${worst:.2f} at most", flush=True)


def settle(job, usd):
    with open(LEDGER, "a+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        write(f, job, usd)


GPU = os.environ.get("GPU") or "L4"
if GPU not in CARDS:
    leave(1, f"GPU is one of {', '.join(CARDS)}, not {GPU}")
if len(sys.argv) != 3 or not os.path.isfile(f"{sys.argv[1]}/run.sh"):
    leave(1, "usage: run.sh <job-dir with a run.sh> <out-dir>")
if not os.path.exists(TOKEN) and "MODAL_TOKEN_ID" not in os.environ:
    none("no token. The owner makes one, in a browser: uvx modal@1.7.1 token new")

import modal  # noqa: E402  (after the checks that need nothing from it)
import app as box  # noqa: E402

try:
    from modal.exception import Error, TimeoutError as ModalTimeout
except ImportError:  # the test's stand-in is one file
    Error, ModalTimeout = modal.exception.Error, modal.exception.TimeoutError

JOB, OUT = sys.argv[1:]
PAINT = CARDS[GPU] + box.CPU * CORE + box.MEMORY * GIB
PREPARE = 2 * CORE + 4 * GIB
steps = [("prepare", box.prepare, PREPARE, 1800)] if os.path.exists(f"{JOB}/prepare.sh") else []
steps.append(("paint", box.paint, PAINT, box.TIMEOUT))
worst = sum(rate * (limit + QUEUE) for _, _, rate, limit in steps)
packed = subprocess.run(["tar", "cz", "-C", JOB, "."], env={**os.environ, "COPYFILE_DISABLE": "1"}, stdout=subprocess.PIPE, check=True).stdout


def call(name, function, limit):
    """One step, started once. Modal runs it again by itself if it takes the machine back, so the deadline is ours."""
    with modal.Queue.ephemeral() as started:
        going = function.spawn(packed, started)
        try:
            try:
                up = started.get(timeout=QUEUE)
            except queue.Empty:
                up = None
            if up is None:
                none(f"no {GPU if name == 'paint' else 'machine'} after {QUEUE:.0f} s")
            return going.get(timeout=limit)
        except BaseException:
            going.cancel(terminate_containers=True)
            raise


def billed():
    try:
        return float(modal.Workspace.from_context().billing.summary().metered_cost)  # before the free credit
    except modal.exception.AuthError:
        raise
    except Error:
        return None  # Modal's guide gives billing reports to the Team plan and up


job, cost, said = uuid.uuid4().hex[:12], 0.0, {"gpu": GPU}
try:
    reserve(job, worst, billed())
    t0 = time.time()
    try:
        with box.app.run():
            said["app_up"] = round(time.time() - t0, 1)
            for name, function, rate, limit in steps:
                t1 = time.time()
                try:
                    got = call(name, function, limit)
                finally:
                    cost += rate * (time.time() - t1)  # with the wait for the machine, so never too little
                said[name] = {"seconds": got["seconds"], "wall": round(time.time() - t1, 1)}
                print(got["log"], flush=True)
                if got["code"] != 0:
                    leave(1, f"{name} failed ({got['code']}):\n{got['log'][-3000:]}")
    finally:
        settle(job, cost)
except (ModalTimeout, TimeoutError) as e:
    leave(1, f"ended after its time limit: {e}")
except Error as e:
    remote = "Remote" in type(e).__name__ or "FunctionCall" in type(e).__name__
    leave(1 if remote else 75, f"{type(e).__name__}: {e}")
said.update(usd=round(cost, 4), wall=round(time.time() - t0, 1))
os.makedirs(OUT, exist_ok=True)
with tarfile.open(fileobj=io.BytesIO(got["out"])) as t:
    t.extractall(OUT, filter="data")
with open(f"{OUT}/timings.json", "w") as f:
    json.dump(said, f)
print(f"{GPU}: wall {said['wall']} s, painting {said['paint']['seconds']} s, at most ${cost:.3f} at list price")
