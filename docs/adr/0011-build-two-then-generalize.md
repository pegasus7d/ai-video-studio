# 0011 Build two, then generalize
Status: accepted
Decision: A seam — interface plus registry plus config routing — exists only where two real implementations exist today. One implementation gets a function.
Why: Over-abstraction is a form of mess, not a defence against it. An agent told "make it extensible" will otherwise produce a factory with one strategy, a plugin system with one plugin, and six layers of indirection.
Consequence: Applied to this plan itself — `plugins/`, npm plugin loading and the `compose` contribute() hook were all dropped from Phase 1 for having exactly one consumer. Anti-pattern list in `docs/07-conventions.md`.
