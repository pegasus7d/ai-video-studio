"""Stub sidecar for protocol tests. Mimics a real one without loading anything."""
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "sidecars"))
from _proto import log, serve  # noqa: E402


def load():
    if os.environ.get("ECHO_FAIL_LOAD") == "1":
        raise RuntimeError("weights not found")
    log("stub loaded")           # stderr: must NOT corrupt the protocol
    print_noise = os.environ.get("ECHO_NOISY") == "1"
    return {"noisy": print_noise}


def handle(model, job):
    if job.get("sleepMs"):
        log("working on it")
        time.sleep(job["sleepMs"] / 1000)
    if job.get("die"):
        for i in range(60):
            log(f"line {i}")
        os._exit(3)
    if model["noisy"]:
        log("a progress bar would go here")
        # A real library does this (mlx_audio prints "Creating new KokoroPipeline").
        # It must not corrupt the protocol.
        print("library chatter straight to stdout")
    if job.get("boom"):
        raise ValueError("unit asked to fail")
    return {"echo": job.get("text", ""), "n": job.get("n", 0)}


if __name__ == "__main__":
    raise SystemExit(serve(load, handle))
