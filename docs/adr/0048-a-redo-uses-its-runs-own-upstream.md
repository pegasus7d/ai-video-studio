# 0048 A redo uses its run's own upstream, and pays for nothing it was not asked for

Status: accepted (owner, 2026-12-27)

`redo` promised a frozen upstream and took it from the cache instead. The cache answers by version and settings, so after an upgrade it has nothing. On 2026-12-27 `redo compose` on a finished painted film, a day after the brain was replaced and the painter's version bumped, wrote the script again and set out to paint all three shots. Only an expired Colab login stopped it.

- **Above the redone stage, a unit is the one that run used**, whatever versions and settings are now, if its files are still there.
- **An edit still reaches what it changes.** The stage is planned twice with today's code, for the earlier run and for this one; only units whose input differs are made. Comparing with the stored hash instead would take a change in our planning code for a change in the film.
- **A provider given new settings with `--set` runs again**, and what depends on it follows.
- **A paid provider (`paid` in the contract: MiniMax H3, and ComfyUI on a server elsewhere) runs in a redo only when its stage is the one named.** Otherwise the redo stops with one line that names the units and the command that would pay for them. A chain ending in `none` does not turn that into a film without its shots.
- A stage that run never had can be named if the recipe has it now (`redo finish`).

What this costs: a fix to a stage above the redone one no longer arrives by itself. Name that stage, or run the film again.
