#!/usr/bin/env bash
# Start ai-video-studio: Ollama + the UI/API server on http://127.0.0.1:${AVS_PORT:-4321}
# First run also does the one-time setup from docs/08-running.md. `./start.sh --build` forces a UI rebuild.
set -euo pipefail
cd "$(dirname "$0")"

# Ollama: the LLM (script) and embeddings. Runs as ~/Library/LaunchAgents/local.ollama.plist
# (a copy of brew's with OLLAMA_MAX_LOADED_MODELS=1 — brew rewrites its own plist, ADR 0006).
export OLLAMA_MAX_LOADED_MODELS=1   # what `avs doctor` checks
ollama list >/dev/null 2>&1 || { launchctl kickstart "gui/$(id -u)/local.ollama"; until ollama list >/dev/null 2>&1; do sleep 1; done; }
ollama list | grep -q "^nomic-embed-text" || ollama pull nomic-embed-text
# The brain, 17.5 GB. Its name is ours, so it is pulled under Hugging Face's name and copied to it.
BRAIN=$(bun -e 'import { BRAIN_MODEL } from "./src/core/brain-model.ts"; console.log(BRAIN_MODEL)')
HF=hf.co/unsloth/Qwen3.5-35B-A3B-GGUF:UD-IQ4_XS
ollama list | grep -q "^$BRAIN:latest" || { ollama pull "$HF" && ollama cp "$HF" "$BRAIN" && ollama rm "$HF"; }

# One-time setup (ponytail: existence checks only; re-run the commands by hand after a deps change)
[ -d node_modules ] || bun install
[ -d ui/node_modules ] || (cd ui && bun install)
if ! sidecars/.venv/bin/python -c "import mlx_whisper" 2>/dev/null; then
  [ -d sidecars/.venv ] || uv venv sidecars/.venv --python 3.12
  UV_HTTP_TIMEOUT=300 bun run sidecar:install
fi
if [ ! -f public/index.html ] || [ "${1:-}" = "--build" ]; then bun run ui:build; fi

# One render at a time (CLAUDE.md): just warn, the UI itself is safe to start
pgrep -f "src/cli/index.ts run" >/dev/null && echo "note: an avs render is already running"

exec bun run ui
