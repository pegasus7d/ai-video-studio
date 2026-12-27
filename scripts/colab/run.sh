#!/bin/bash
# Runs one job on a Colab GPU (../gpu.sh has the contract; docs/08-running.md, "On a Colab GPU").
#
#   scripts/colab/run.sh <job-dir> <out-dir>        GPU=L4 or A100 for a faster card than the T4
#   scripts/colab/run.sh --stop
#
# The session `avs` stays up for the next job, with the weights on it, and ends itself after 15 minutes without work
# (AVS_BRAIN_IDLE_MIN), because it costs units. The VM fetches sd-cli's official build; AVS_COLAB_TGZ is our own, sent
# only when that one does not run. The work on the VM is remote.py. Exit 75: no GPU, or Colab was lost on the way, so the next backend is asked. Any other: the job failed.
# ponytail: one job at a time, no lock around the session.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
TGZ=${AVS_COLAB_TGZ:-$HERE/../../models/colab/sdcpp-cuda-t4.tgz}
S=avs GPU=${GPU:-T4} MEM=--high-mem   # H3's weights, about 30 GB, wait in RAM
command -v colab >/dev/null || { echo "Colab cannot: no colab CLI (uv tool install google-colab-cli)" >&2; exit 75; }
. "$HERE/session.sh"
if [ "${1:-}" = --stop ]; then stop; exit 0; fi
{ [ $# = 2 ] && [ -f "$1/run.sh" ]; } || die "usage: run.sh <job-dir> <out-dir> | --stop"
die() { echo "Colab cannot: $*" >&2; exit 75; }
send() { # a slow uplink times out now and then; the CLI's error holds the session's token
  local to why; to=/content/$(basename "$1")
  for _ in 1 2 3 4 5; do why=$(colab upload -s $S "$1" "$to" 2>&1) && return; sleep "${PAUSE:-3}"; done
  die "could not send $(basename "$1"): $(sed 's/token=[^& ]*/token=.../g' <<<"$why" | tail -c 300)"
}

T0=$SECONDS
if ! start; then
  # An account may give one GPU at a time. The brain has the Mac to answer for it, so the shot goes first.
  alive brain || die "no $GPU to be had"
  echo "the brain gives up its GPU; the Mac answers until brain.sh up" >&2
  colab stop -s brain
  start || die "no $GPU to be had"
fi
[ ! -f "$TGZ" ] || KEY=$(shasum -a 256 "$TGZ" | cut -c1-12)
COPYFILE_DISABLE=1 tar czf "$TMP/job.tgz" -C "$1" .
send "$TMP/job.tgz"
step prepare | tee "$TMP/prepared" || die "the weights did not come"
if grep -q NEED_BINARY "$TMP/prepared"; then
  NEED=$(step need) || die "the session does not answer"
  # In small parts, because the CLI puts a whole file into one request; and without the static library.
  if [ -f "$TGZ" ]; then
    tar cf - --exclude '*.a' "@$TGZ" | gzip -n | split -b "${PART:-4m}" - "$TMP/sd.tgz.$KEY."
    for f in "$TMP"/sd.tgz.*; do if grep -q "$(basename "$f")" <<<"$NEED"; then rm "$f"; fi; done
  fi
  export -f send die; export S PAUSE
  find "$TMP" -name 'sd.tgz.*' -print0 | xargs -0 -P 2 -I{} bash -c 'send "$1"' _ {} || die "sd-cli did not get there"
  echo "sd-cli sent after $((SECONDS - T0)) s"
  BUILT=$(step binary | tee /dev/stderr) || die "no sd-cli runs there"
  if [[ $BUILT == *REBUILT* ]]; then
    colab download -s $S /content/sdcpp-cuda-t4.tgz "$TGZ.new"
    echo "the saved sd-cli did not run there; a new build is in $TGZ.new"
  fi
fi
SETUP=$((SECONDS - T0)); T1=$SECONDS
step job | tee "$TMP/said" || { if grep -q "^the job failed" "$TMP/said"; then { sed -n '/^the job failed/,$p' "$TMP/said"; echo "the job failed on Colab"; } >&2; exit 1; fi; die "the session was lost"; }
colab download -s $S /content/got.tgz "$TMP/got.tgz" || die "the result did not come back"
[ -s "$TMP/got.tgz" ] || die "nothing came back"
mkdir -p "$2"
tar xzf "$TMP/got.tgz" -C "$2"
echo "{\"backend\": \"colab\", \"gpu\": \"$GPU\", \"setup_s\": $SETUP, \"job_s\": $((SECONDS - T1))}" > "$2/timings.json"
echo "Colab $GPU: setup $SETUP s, job $((SECONDS - T1)) s (session $S is still up; --stop ends it)"
