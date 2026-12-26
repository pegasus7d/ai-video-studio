#!/bin/bash
# The studio's brain, Qwen3.5-35B-A3B, on a free Colab T4 (docs/08-running.md, "The brain on a free Colab T4").
#
#   scripts/colab/brain.sh up        start or reuse the session, load the model, open the tunnel
#   scripts/colab/brain.sh status    who answers now
#   scripts/colab/brain.sh down      close the tunnel and stop the session
#
# While it is up it answers at http://127.0.0.1:11435 and the studio uses it (src/shared/brain.ts); whenever it
# is not, the Mac's Ollama answers. A repaint on the same session stops it: run `up` again afterwards.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
MODEL=qwen3.5-35b-a3b
SOCK=${AVS_BRAIN_SOCK:-$HOME/.config/colab-cli/avs-brain.sock}
case "${1:-}" in up|down|status) ;; *) echo "usage: brain.sh up|down|status" >&2; exit 1 ;; esac
. "$HERE/session.sh"

tunnel() { ssh -S "$SOCK" -O check avs-brain 2>/dev/null; }
# The share of the model on the GPU, or nothing when it is not loaded.
loaded() {
  curl -s -m 5 http://127.0.0.1:11435/api/ps | python3 -c "
import json, sys
for m in json.load(sys.stdin)['models']:
    if m['name'] == '$MODEL:latest': print(f\"{100 * m['size_vram'] // m['size']}% on the GPU\")" 2>/dev/null || true
}
case $1 in
  status)
    if alive; then echo "session $S is up"; else echo "no session $S"; fi
    if tunnel; then echo "the tunnel is open"; else echo "no tunnel"; fi
    SHARE=$(loaded)
    if [ -n "$SHARE" ]; then echo "Colab answers ($SHARE)"; else echo "the Mac answers"; fi ;;
  down)
    if tunnel; then ssh -S "$SOCK" -O exit avs-brain 2>/dev/null || true; fi
    stop ;;
  up)
    start
    step brain
    if ! tunnel; then
      rm -f "$SOCK"; mkdir -p "$(dirname "$SOCK")"
      # --force: a tunnel that died still holds the VM's one SSH slot. ServerAlive: a dead one closes, and the Mac takes over.
      ssh -fN -M -S "$SOCK" -L 127.0.0.1:11435:127.0.0.1:11434 -o "ProxyCommand=colab ssh --proxy-mode --force -s $S" \
        -o ExitOnForwardFailure=yes -o ServerAliveInterval=10 -o ServerAliveCountMax=3 -o BatchMode=yes \
        -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR root@avs-brain </dev/null >/dev/null 2>"$TMP/ssh.err" \
        || die "no tunnel: $(cat "$TMP/ssh.err")"
    fi
    SHARE=$(loaded)
    [ -n "$SHARE" ] || die "the tunnel is open but the model does not answer through it"
    echo "the brain is up after $SECONDS s, $SHARE: http://127.0.0.1:11435 (brain.sh down ends it)" ;;
esac
