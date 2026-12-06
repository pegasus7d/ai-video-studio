"""Shared sidecar protocol (ADR 0002).

One spawn per stage batch, not per call: reloading FLUX ~180 times would add 20-30
minutes and brutal thermal churn to every render. Jobs arrive as JSONL on stdin, events
leave as JSONL on stdout. Process alive == Governor lease held. No port, no daemon.

stdout carries ONLY protocol lines. Library code cannot be trusted to honour that —
mlx_audio prints "Creating new KokoroPipeline" straight to stdout — so the real stdout is
captured at import and `sys.stdout` is rebound to stderr. Anything a model prints is then
diagnostic by construction rather than by good manners.
"""
from __future__ import annotations

import json
import sys
import time
from typing import Any, Callable, Iterator

# Grab the real stdout before any library can write to it, then make `print()` harmless.
_PROTOCOL = sys.stdout
sys.stdout = sys.stderr


def read_jobs() -> Iterator[dict[str, Any]]:
    for line in sys.stdin:
        line = line.strip()
        if line:
            yield json.loads(line)


def emit(event: dict[str, Any]) -> None:
    _PROTOCOL.write(json.dumps(event, separators=(",", ":")) + "\n")
    _PROTOCOL.flush()


def log(message: str) -> None:
    """Model chatter belongs on stderr; stdout is the protocol."""
    sys.stderr.write(f"{message}\n")
    sys.stderr.flush()


def serve(load: Callable[[], Any], handle: Callable[[Any, dict[str, Any]], dict[str, Any]]) -> int:
    """Load once, then stream one result per job.

    A result is emitted as soon as it exists, so a crash mid-batch costs one unit:
    everything already streamed has been persisted by the caller.
    """
    try:
        started = time.monotonic()
        model = load()
        emit({"type": "ready", "loadMs": int((time.monotonic() - started) * 1000)})
    except Exception as err:  # noqa: BLE001 - reported to the caller, not swallowed
        emit({"type": "fatal", "error": f"{type(err).__name__}: {err}"})
        return 1

    for job in read_jobs():
        unit_id = job.get("unitId", "?")
        started = time.monotonic()
        try:
            out = handle(model, job)
            emit({"type": "result", "unitId": unit_id, "ok": True,
                  "durationMs": int((time.monotonic() - started) * 1000), **out})
        except Exception as err:  # noqa: BLE001
            emit({"type": "result", "unitId": unit_id, "ok": False,
                  "error": f"{type(err).__name__}: {err}"})
    return 0
