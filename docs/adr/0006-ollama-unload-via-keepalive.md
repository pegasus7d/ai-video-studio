# 0006 Ollama residency is controlled via keep_alive, not the Governor
Status: accepted
Decision: Ollama providers' `unload()` sends `keep_alive: 0`; the Governor polls `/api/ps` and refuses a heavy MLX lease until it reports empty, with a bounded wait then a clear failure.
Why: Ollama is a daemon with its own residency policy that we do not own. If qwen stays resident while FLUX loads, peak is ~11 GB plus activations on a 16 GB machine — an OOM or a thrash.
Consequence: A few seconds of model reload when alternating script and beats. Negligible, because stage batching means that alternation happens a handful of times per run, not per unit. `doctor` verifies OLLAMA_MAX_LOADED_MODELS=1.
