"""A stand-in for the Modal client (test/scripts/modal-run.test.ts): functions run here, in $FAKE, and each call is logged."""
import contextlib
import json
import os
import queue
from types import SimpleNamespace

FAKE = os.environ["FAKE"]
SAY = os.environ.get("SAY", "")


def log(*what):
    with open(f"{FAKE}/calls", "a") as f:
        f.write(" ".join(map(str, what)) + "\n")


class exception:
    class Error(Exception): ...
    class AuthError(Error): ...
    class PermissionDeniedError(Error): ...
    class TimeoutError(Error): ...


class Image:
    @staticmethod
    def from_registry(*a, **k): return Image()
    def __getattr__(self, name): return lambda *a, **k: self


class Volume:
    @staticmethod
    def from_name(name, **k): return Volume()
    def commit(self): log("commit")


class Queue:
    @staticmethod
    @contextlib.contextmanager
    def ephemeral(): yield Q()


class Q(queue.Queue):
    def get(self, timeout=None):
        try: return super().get(timeout=0)
        except queue.Empty: raise


class Call:
    def __init__(self, f, a): self.f, self.a = f, a
    def get(self, timeout=None):
        if SAY == "slow": raise exception.TimeoutError("slow")
        return self.f(*self.a)
    def cancel(self, **k): log("cancel")


class Function:
    def __init__(self, f, k): self.f, self.k = f, k
    def spawn(self, *a):
        log("spawn", self.f.__name__, self.k.get("gpu"))
        started = a[-1]
        if not (SAY == "no-gpu" and self.k.get("gpu")): started.put("up")
        return Call(self.f, a)


class App:
    def __init__(self, name): ...
    def function(self, **k): return lambda f: Function(f, k)
    @contextlib.contextmanager
    def run(self):
        if SAY == "auth": raise exception.AuthError("Token invalid")
        log("run")
        yield


class Workspace:
    @staticmethod
    def from_context(): return Workspace()
    @property
    def billing(self): return self
    def summary(self):
        if "BILLED" not in os.environ: raise exception.PermissionDeniedError("not on this plan")
        return SimpleNamespace(metered_cost=float(os.environ["BILLED"]))
