# 0004 The pipeline batches by model, not by scene
Status: accepted
Decision: `Provider.run()` receives the entire batch of pending units and yields results one at a time. The scheduler groups pending units by resolved provider.
Why: 16 GB allows one heavy model resident at a time. Iterating scene-by-scene would load and unload models ~180 times per video. Batching makes residency a kernel property rather than each provider's problem, and per-unit yielding gives crash-safe incremental persistence for free.
Consequence: Fallback to a second provider happens as a second pass after the primary group finishes, not inline per unit. Worst case is two load/unload cycles per stage; per-unit swapping is forbidden by the memory budget.
