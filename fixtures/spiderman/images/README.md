# Reference images

Drop stills here, named so they sort into story order: `01-....jpg`, `02-....png`.
`.png`, `.jpg`, `.jpeg`, `.webp` and `.avif` are read; everything else is ignored.

Two ways to use them, chosen in a profile:

**Use them as-is** — no generation at all:

    image: [local/folder]
    providers:
      local/folder: { dir: fixtures/spiderman/images }

**Use them as references** — FLUX restyles each one to match the beat's shot
description, so the subject stays recognisable and the look stays consistent:

    image: [mlx/flux2-klein]
    providers:
      mlx/flux2-klein:
        referenceDir: fixtures/spiderman/images
        imageStrength: 0.55      # 0 keeps the reference, 1 ignores it

Fewer images than beats is fine: they cycle.

A note on what you put here. Film stills and promotional images are owned by their
studios. Using them for commentary and criticism is how explainer channels generally
operate, but that is a judgement about your use and your platform, not something this
repo decides. Nothing here is downloaded automatically — these are files you choose to
put in.
