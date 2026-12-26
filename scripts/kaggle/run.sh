#!/bin/bash
# Runs one job on a free Kaggle T4 and brings back what it made (docs/08-running.md, "On a free Kaggle T4").
#
#   scripts/kaggle/run.sh <job-dir> <out-dir>
#   scripts/kaggle/run.sh --check       sends nothing and runs for a minute: does the account get a GPU and the internet?
#
# The job is a folder with a run.sh, and perhaps a prepare.sh that runs before it (../gpu.sh). It runs on the kernel beside bin/sd-cli, with the internet on, and what it
# puts in $OUT comes back with timings.json and the log. Both datasets and the kernel are private.
# Exit 75: Kaggle has no GPU for us now, so use the next machine. Any other failure is the job's own.
# QUEUE=180 is how long it may wait for a machine, TIMEOUT=3600 how long it may run (both seconds).
# ponytail: one job at a time, as the kernel and the job's dataset have one name each.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
TGZ=${AVS_COLAB_TGZ:-$HERE/../../models/colab/sdcpp-cuda-t4.tgz}
none() { echo "Kaggle: $*" >&2; exit 75; }
die() { echo "Kaggle: $*" >&2; exit 1; }
if [ "$*" = --check ]; then JOB=''
else
  [ $# = 2 ] && [ -f "$1/run.sh" ] || die "usage: run.sh <job-dir with a run.sh> <out-dir> | --check"
  JOB=$1 OUT=$2
fi
PATH=$PATH:$HOME/.local/bin   # where uv puts it
command -v kaggle >/dev/null || none "no CLI: uv tool install kaggle"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

quota() { kaggle quota --format json 2>"$TMP/err" | python3 -c "
import json, sys
print(next(r['$1'] for r in json.load(sys.stdin) if r['resource'] == 'GPU'))" 2>/dev/null; }
LEFT=$(quota remaining) || none "$(tail -3 "$TMP/err")"
awk "BEGIN { exit !(${LEFT%h} >= 0.5) }" || none "only $LEFT of this week's GPU hours left"
USED=$(quota used)
ME=$(kaggle config view | sed -n 's/^- username: //p')
[ -n "$ME" ] || none "the CLI does not know whose token it is"

ready() { # a new dataset is not to be read for some seconds
  for _ in $(seq 60); do [ "$(kaggle datasets status "$ME/$1" 2>/dev/null)" != ready ] || return 0; sleep "${POLL:-5}"; done
  die "the dataset $1 did not become ready"
}
put() { # folder, dataset: made the first time, a new version in place of the old one after that
  printf '{"title": "%s", "id": "%s/%s", "licenses": [{"name": "other"}]}\n' "$2" "$ME" "$2" > "$1/dataset-metadata.json"
  if kaggle datasets status "$ME/$2" >/dev/null 2>&1; then kaggle datasets version -p "$1" -m "$2" -d -q
  else kaggle datasets create -p "$1" -q; fi > "$TMP/put" 2>&1 || die "could not send $2: $(tail -3 "$TMP/put")"
  ready "$2"
}
T0=$SECONDS NAME='' INPUTS=''
mkdir "$TMP/job" "$TMP/kernel"
if [ -z "$JOB" ]; then
  OUT=$TMP/out TIMEOUT=300
else
  # Named .bin, because Kaggle unpacks archives it knows.
  if ! kaggle datasets status "$ME/avs-sdcpp" >/dev/null 2>&1; then
    [ -f "$TGZ" ] || die "no prebuilt sd-cli at $TGZ (AVS_COLAB_TGZ)"
    "$HERE/run.sh" --check || exit $?   # 83 MB is not sent to an account that gets no GPU
    mkdir "$TMP/sdcpp"
    tar cf - --exclude '*.a' "@$TGZ" | gzip -n > "$TMP/sdcpp/sdcpp.bin"
    put "$TMP/sdcpp" avs-sdcpp
    echo "sd-cli sent in $((SECONDS - T0)) s"
  fi
  COPYFILE_DISABLE=1 tar czf "$TMP/job.bin" -C "$JOB" .
  NAME=job-$(shasum -a 256 "$TMP/job.bin" | cut -c1-16).bin
  mv "$TMP/job.bin" "$TMP/job/$NAME"
  put "$TMP/job" avs-job
  INPUTS="\"$ME/avs-sdcpp\", \"$ME/avs-job\""
fi
sed "s/@JOB@/$NAME/" "$HERE/kernel.py" > "$TMP/kernel/kernel.py"
cat > "$TMP/kernel/kernel-metadata.json" <<END
{"id": "$ME/avs-run", "title": "avs run", "code_file": "kernel.py", "language": "python", "kernel_type": "script",
 "is_private": true, "enable_gpu": true, "enable_internet": true, "dataset_sources": [$INPUTS]}
END
SENT=$((SECONDS - T0)); T1=$SECONDS
kaggle kernels push -p "$TMP/kernel" --accelerator NvidiaTeslaT4 -t "${TIMEOUT:-3600}" > "$TMP/push" 2>&1 || none "$(tail -3 "$TMP/push")"
VERSION=$(sed -n 's/.*Kernel version \([0-9]*\) .*/\1/p' "$TMP/push")
[ -n "$VERSION" ] || none "$(tail -3 "$TMP/push")"
if grep "not valid" "$TMP/push" >&2; then die "Kaggle left an input out"; fi

QUEUED=
while :; do
  SAID=$(kaggle kernels status "$ME/avs-run/$VERSION" 2>&1) || true
  case $SAID in
    *COMPLETE*) break ;;
    *ERROR* | *CANCEL*) FAILED=1; break ;;
    *RUNNING*) [ -n "$QUEUED" ] || { QUEUED=$((SECONDS - T1)); echo "running after $QUEUED s in the queue"; } ;;
    *QUEUED*) if ((SECONDS - T1 >= ${QUEUE:-180})); then
        kaggle kernels delete -y "$ME/avs-run" >/dev/null 2>&1 || echo "could not take the run back: https://www.kaggle.com/$ME/avs-run" >&2
        none "no GPU after ${QUEUE:-180} s in the queue"
      fi ;;
  esac
  # A status that cannot be read is asked for again, but not past the run's own limit.
  ((SECONDS - T1 < ${TIMEOUT:-3600} + ${QUEUE:-180} + 300)) || die "no end to be seen: $SAID"
  sleep "${POLL:-10}"
done
mkdir -p "$OUT"
kaggle kernels output "$ME/avs-run/$VERSION" -p "$OUT" -o -q > "$TMP/get" 2>&1 || die "could not fetch the output: $(tail -3 "$TMP/get")"
if [ -n "${FAILED:-}" ]; then
  # The log is JSON, a piece of text to a line.
  WHY=$(python3 -c "
import json, sys
s = open(sys.argv[1]).read()
try: s = ''.join(p['data'] for p in json.loads(s))
except ValueError: pass
print('\n'.join(l for l in s.split('\n') if 'NbConvert' not in l and 'dist-packages' not in l)[-3000:])" "$OUT/avs-run.log" 2>/dev/null || true)
  case $WHY in *NO_GPU:* | *NO_INTERNET:*) none "$(grep -E "NO_(GPU|INTERNET):" <<<"$WHY" | head -1)" ;; esac
  die "the job failed: $SAID
$WHY"
fi
if [ -z "$JOB" ]; then echo "Kaggle gave a GPU and the internet, ${QUEUED:-under ${POLL:-10}} s in the queue"; exit 0; fi
echo "wall $((SECONDS - T0)) s: sent in $SENT, queued ${QUEUED:-?}, the rest running; $(cat "$OUT/timings.json")"
echo "GPU hours used this week: $USED before, $(quota used) now"
