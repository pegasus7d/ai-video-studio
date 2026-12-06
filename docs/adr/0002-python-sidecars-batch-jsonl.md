# 0002 Python sidecars take a whole batch per spawn
Status: accepted
Decision: MLX models run as Python CLIs spawned once per stage batch, reading jobs as JSONL and emitting events as JSONL. Not one spawn per call.
Why: One spawn per image would reload FLUX ~180 times (~6-10s each), adding 20-30 minutes and brutal thermal churn to every render. Batch-per-spawn costs nothing extra and matches the Governor's lease lifetime: process alive == lease held.
Consequence: A crash mid-batch kills the batch, but results already streamed are persisted, so resume costs one unit. Still a CLI: no port, no daemon.
