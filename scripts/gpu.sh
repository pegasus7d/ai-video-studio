#!/bin/bash
# Runs one job on the first backend that has a GPU for it: Colab, then the Mac.
#
#   scripts/gpu.sh <job-dir> <out-dir>
#
# The job is a folder with a run.sh, which writes to $OUT, and perhaps a prepare.sh, which only downloads, into m/. Both
# find bin/sd-cli beside them. A backend is scripts/<name>/run.sh with these same arguments; it exits 75 when it has no
# GPU for us, and then the next is asked at once. Any other failure is the job's own and ends it: it would be paid for
# again and fail again. Exit 75 here: not even the Mac can. BACKENDS="modal colab mac" is another order:
# Modal and Kaggle are off until the owner says so.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
[ $# = 2 ] || { echo "usage: gpu.sh <job-dir> <out-dir>" >&2; exit 1; }
for WHERE in ${BACKENDS:-colab mac}; do
  [ -x "$HERE/$WHERE/run.sh" ] || continue
  CODE=0
  "$HERE/$WHERE/run.sh" "$1" "$2" || CODE=$?
  [ $CODE = 75 ] || { [ $CODE != 0 ] || echo "done on $WHERE"; exit $CODE; }
done
exit 75
