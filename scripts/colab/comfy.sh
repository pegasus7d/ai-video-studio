#!/bin/bash
# ComfyUI on a paid Colab GPU, answered on this Mac at http://127.0.0.1:8189 through ssh (docs/08-running.md).
#
#   scripts/colab/comfy.sh up [A100|L4|T4] [node ...]   session `comfy`: installs and starts the server
#   scripts/colab/comfy.sh fetch seedvr2|relayvsr|h3-shot|h3|ltx   weights onto the VM; ltx wants HF_TOKEN
#   scripts/colab/comfy.sh tunnel                       stays in the foreground; then AVS_COMFY_URL=http://127.0.0.1:8189
#   scripts/colab/comfy.sh log | stop
#
# The server listens only inside the VM: a public tunnel would let anyone with the address run jobs on it.
# One GPU at a time on the account: `up` refuses while another session is alive.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
S=comfy
die() { echo "$*" >&2; exit 1; }
vm() { local out; out=$(colab exec -s $S --timeout 60 --env CMD="$1" -f "$HERE/remote_sh.py" 2>&1) || true; echo "${out%@exit *}"; [[ $out == *"@exit 0"* ]]; }
send() { colab upload -s $S "$1" "$2" >/dev/null; }
# Detached on the VM, so a lost connection does not end it. Five silent answers in a row are given up on.
job() { # <name> <command>
  vm "cd /content/avs; rm -f $1.code; nohup bash -c '$2; echo \$? > $1.code' > $1.log 2>&1 < /dev/null &" || die "could not start $1"
  local said miss=0
  while :; do
    if said=$(vm "cd /content/avs; tail -n 2 $1.log; [ ! -f $1.code ] || echo @done \$(cat $1.code)"); then miss=0; else miss=$((miss + 1)); [ $miss -lt 5 ] || die "the VM does not answer: $said"; fi
    [[ $said != *"@done 0"* ]] || { echo "$said"; return 0; }
    [[ $said != *"@done "* ]] || { vm "tail -n 40 /content/avs/$1.log"; return 1; }
    sleep "${PAUSE:-15}"
  done
}
command -v colab >/dev/null || die "no colab CLI: uv tool install google-colab-cli"
case ${1:-} in
  up)
    gpu=${2:-A100}; shift; [ $# = 0 ] || shift
    live=$(colab sessions | grep '^\[' | grep -v '^\[colab\] No active' || true)
    if ! grep -q "^\[$S\]" <<<"$live"; then
      [ -z "$live" ] || die "the account's GPU is in use: $live"
      colab new -s $S --gpu "$gpu" --high-mem # the weights, about 44 GB, wait in RAM
    fi
    vm 'mkdir -p /content/avs/scripts/comfy; nvidia-smi --query-gpu=name,memory.total --format=csv,noheader; free -g | sed -n 2p; df -h /content | tail -1'
    for f in install.sh fetch.sh; do send "$HERE/../comfy/$f" "/content/avs/scripts/comfy/$f"; done
    job install "COMFY_SYSTEM=1 bash scripts/comfy/install.sh ${*:-gguf}"
    vm 'cd /content/avs/vendor/ComfyUI; curl -sf 127.0.0.1:8188/api/system_stats >/dev/null || { nohup python3 main.py --listen 127.0.0.1 --port 8188 --offline --disable-auto-launch > /content/avs/server.log 2>&1 < /dev/null & }
        for _ in $(seq 50); do curl -sf 127.0.0.1:8188/api/system_stats >/dev/null && exit 0; sleep 1; done; tail -n 20 /content/avs/server.log; exit 1' ;;
  fetch)
    case ${2:-} in seedvr2 | relayvsr | h3-shot | h3) ;; ltx) : "${HF_TOKEN:?a Hugging Face read token, from an account that accepted the LTX licence}" ;; *) die "fetch what? seedvr2, relayvsr, h3-shot, h3 or ltx" ;; esac
    tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT; printf %s "${HF_TOKEN:-}" > "$tmp"
    send "$tmp" /content/avs/.hf
    job fetch "HF_TOKEN=\$(cat .hf) bash scripts/comfy/fetch.sh $2 models" || { vm 'rm -f /content/avs/.hf'; exit 1; }
    vm 'rm -f /content/avs/.hf' ;;
  tunnel)
    exec ssh -N -L 127.0.0.1:8189:127.0.0.1:8188 -o ExitOnForwardFailure=yes -o ServerAliveInterval=20 -o StrictHostKeyChecking=accept-new \
      -o UserKnownHostsFile="$HOME/.cache/avs-colab-hosts" -o ProxyCommand="colab ssh --proxy-mode -s $S" "root@$S" ;;
  log) vm 'tail -n 40 /content/avs/server.log' ;;
  stop) colab stop -s $S ;;
  *) sed -n 2,12p "$0"; exit 1 ;;
esac
