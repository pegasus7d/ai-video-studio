#!/bin/bash
# Every render of arms B, C and D: one lock per shot, so other work can run in between. Then the sheets.
set -euo pipefail
cd "$(dirname "$0")/../../.."
trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP
for arm in B C D; do for shot in rest fall soar; do (
  until mkdir ~/Lab/avs-wt/.heavy-lock 2>/dev/null; do sleep 5; done
  trap 'rmdir ~/Lab/avs-wt/.heavy-lock' EXIT; trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP
  sidecars/.venv/bin/python scripts/experiments/shot-ab/run.py render $arm $shot
) done; done
sidecars/.venv/bin/python scripts/experiments/shot-ab/run.py sheets
