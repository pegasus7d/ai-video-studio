#!/bin/bash
# `bun run ui` runs this first: build the page into public/ when anything it is made from is newer than it.
new=$([ -f public/index.html ] && find ui/src ui/public ui/index.html ui/package.json ui/bun.lock ui/vite.config.ts -newer public/index.html 2>/dev/null | head -1 || echo "no page yet")
[ -z "$new" ] && exit 0
echo "building the page ($new)"
(cd ui && bun install --frozen-lockfile && bun run build) || echo "the page did not build: what is served is the last one that did" >&2
exit 0
