#!/bin/bash
# Paints one shot with Wan2.1 VACE on a free Colab T4 (docs/08-running.md, "On a free Colab T4").
#
#   scripts/colab/repaint.sh <control-dir> <reference.png> <prompt-file> <WxH> <out.mp4>
#   scripts/colab/repaint.sh --stop
#
# The session `avs` stays up for the next shot; --stop ends it. FRAMES=17 paints only the first 17
# control frames (default: all of them; 4n+1). AVS_COLAB_TGZ is the prebuilt CUDA sd-cli. The work
# on the VM is remote.py, beside this file. ponytail: one shot at a time, no lock around the session.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
S=avs
TGZ=${AVS_COLAB_TGZ:-$HERE/../../models/colab/sdcpp-cuda-t4.tgz}
die() { echo "$*" >&2; exit 1; }
alive() { grep -q "^\[$S\]" <<<"$(colab sessions)"; }
# The CLI sometimes loses its connection, or loses one message and then waits for ever (--timeout does not cover
# its own first call). remote.py speaks every 15 s, so a minute of silence is that. Every step can run twice, so a
# lost connection is tried again; a step that failed by itself is not.
step() {
  local pid line code err="$TMP/$1.err" pipe="$TMP/$1.pipe"
  for _ in 1 2 3 4 5; do
    rm -f "$pipe"; mkfifo "$pipe"; code=silent
    { colab exec -s $S --timeout 0 --env STEP="$1" --env KEY="$KEY" -f "$HERE/remote.py" 2>"$err" && echo "@exit 0" || echo "@exit 1"; } >"$pipe" &
    pid=$!
    while IFS= read -r -t "${SILENCE:-60}" line; do
      case $line in *"@exit "[01]) code=${line##* }; line=${line%@exit*}; [ -z "$line" ] || echo "$line"; break ;; esac
      echo "$line"
    done <"$pipe"
    [ "$code" != 0 ] || return 0
    if [ "$code" = silent ]; then pkill -P $pid || true; kill $pid 2>/dev/null || true
    elif ! grep -qE 'WebSocketConnectionClosed|Connection was lost' "$err"; then break; fi
    echo "connection lost, trying $1 again" >&2
  done
  cat "$err" >&2
  return 1
}
send() { # a slow uplink times out now and then; the CLI's error holds the session's token
  local to why; to=/content/$(basename "$1")
  for _ in 1 2 3 4 5; do why=$(colab upload -s $S "$1" "$to" 2>&1) && return; sleep "${PAUSE:-3}"; done
  die "could not send $(basename "$1"), run it again to go on from here: $(sed 's/token=[^& ]*/token=.../g' <<<"$why" | tail -c 300)"
}

command -v colab >/dev/null || die "no colab CLI: uv tool install google-colab-cli"
if [ "${1:-}" = --stop ]; then
  if alive; then colab stop -s $S; else echo "no session $S"; fi
  exit 0
fi
[ $# = 5 ] || die "usage: repaint.sh <control-dir> <reference.png> <prompt-file> <WxH> <out.mp4> | --stop"
CONTROL=$1 REF=$2 PROMPT=$3 SIZE=$4 OUT=$5
[[ $SIZE =~ ^([0-9]+)x([0-9]+)$ ]] || die "size is WxH, not $SIZE"
W=${BASH_REMATCH[1]} H=${BASH_REMATCH[2]}
(( W > 0 && H > 0 && W % 16 == 0 && H % 16 == 0 )) || die "$SIZE: both sides must be multiples of 16"
for f in "$REF" "$PROMPT"; do [ -f "$f" ] || die "no file $f"; done
HAVE=$(find "$CONTROL" -maxdepth 1 -name '[0-9]*.png' | wc -l | tr -d ' ')
N=${FRAMES:-$HAVE}
[[ $N =~ ^[0-9]+$ ]] && (( N % 4 == 1 )) || die "frames must be 4n+1, not $N"
(( N <= HAVE )) || die "$CONTROL holds $HAVE frames, not $N"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
T0=$SECONDS
alive || colab new -s $S --gpu T4
alive || die "no session: the free T4 may be used up for today (colab usage)"
KEY=none
[ ! -f "$TGZ" ] || KEY=$(shasum -a 256 "$TGZ" | cut -c1-12)
NEED=$(step need)
if [[ $NEED == *NEED_BINARY* ]]; then
  # In small parts, because the CLI puts a whole file into one request; and without the static library.
  if [ -f "$TGZ" ]; then
    tar cf - --exclude '*.a' "@$TGZ" | gzip -n | split -b "${PART:-4m}" - "$TMP/sd.tgz.$KEY."
    for f in "$TMP"/sd.tgz.*; do if grep -q "$(basename "$f")" <<<"$NEED"; then rm "$f"; fi; done
  fi
  step models & MODELS=$!
  export -f send die; export S PAUSE
  find "$TMP" -name 'sd.tgz.*' -print0 | xargs -0 -P 2 -I{} bash -c 'send "$1"' _ {}
  echo "sd-cli sent after $((SECONDS - T0)) s"
  wait $MODELS
  BUILT=$(step binary | tee /dev/stderr)
  if [[ $BUILT == *REBUILT* ]]; then
    colab download -s $S /content/sdcpp-cuda-t4.tgz "$TGZ.new"
    echo "the saved sd-cli did not run there; a new build is in $TGZ.new"
  fi
else
  step models
fi

mkdir -p "$TMP/job/control"
find "$CONTROL" -maxdepth 1 -name '[0-9]*.png' | sort | head -n "$N" | while IFS= read -r f; do cp "$f" "$TMP/job/control/"; done
cp "$REF" "$TMP/job/reference.png"
cp "$PROMPT" "$TMP/job/prompt.txt"
echo "$W $H $N" > "$TMP/job/size"
COPYFILE_DISABLE=1 tar czf "$TMP/job.tgz" -C "$TMP/job" .   # no ._ files: sd-cli would read them as frames
send "$TMP/job.tgz"
SETUP=$((SECONDS - T0)); T1=$SECONDS
step render
RENDER=$((SECONDS - T1))
mkdir -p "$(dirname "$OUT")"
colab download -s $S /content/job/out.mp4 "$OUT"
[ -s "$OUT" ] || die "nothing came back"
echo "setup $SETUP s, render $RENDER s, $N frames at $SIZE: $OUT (session $S is still up; --stop ends it)"
