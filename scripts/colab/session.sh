# What run.sh and brain.sh share: a Colab session, named $S with a $GPU (and $MEM), and how to run a step of remote.py on it.
# Sourced, not run.
KEY=none
die() { echo "$*" >&2; exit 1; }
alive() { grep -q "^\[${1:-$S}\]" <<<"$(colab sessions)"; }
start() {
  alive || colab new -s "$S" --gpu "$GPU" ${MEM:-} || true
  alive
}
stop() { if alive; then colab stop -s $S; else echo "no session $S"; fi; }
# The CLI sometimes loses its connection, or loses one message and then waits for ever (--timeout does not cover
# its own first call). remote.py speaks every 15 s, so a minute of silence is that. Every step can run twice, so a
# lost connection is tried again; a step that failed by itself is not.
step() {
  local pid line code err="$TMP/$1.err" pipe="$TMP/$1.pipe"
  for _ in 1 2 3 4 5; do
    rm -f "$pipe"; mkfifo "$pipe"; code=silent
    { colab exec -s $S --timeout 0 --env STEP="$1" --env KEY="$KEY" --env IDLE_MIN="${AVS_BRAIN_IDLE_MIN:-15}" -f "$HERE/remote.py" 2>"$err" && echo "@exit 0" || echo "@exit 1"; } >"$pipe" &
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

command -v colab >/dev/null || die "no colab CLI: uv tool install google-colab-cli"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
