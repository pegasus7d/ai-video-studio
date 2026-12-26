#!/bin/bash
# Runs one job on a Modal GPU and brings back what it made (docs/08-running.md, "On a Modal GPU").
#
#   scripts/modal/run.sh <job-dir> <out-dir>        GPU=A100-40GB for a faster card than the L4
#
# The job is a folder with a run.sh, and a prepare.sh if it has something to download. prepare.sh runs first, on a
# machine without a GPU. Both see bin/sd-cli and m/, which is kept between jobs; what run.sh puts in $OUT comes back.
# Exit 75: no GPU for us now (no token, none free, or the month's $25), so use the next machine. Any other failure is
# the job's own. QUEUE=180 is how long to wait for a machine, TIMEOUT=2400 how long it may paint (both seconds).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
export PYTHONPATH="$HERE${PYTHONPATH:+:$PYTHONPATH}"
exec ${AVS_MODAL_PY:-uv run -q --no-project --python 3.12 --with modal==1.7.1 python} "$HERE/run.py" "$@"
