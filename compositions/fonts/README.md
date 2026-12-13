# Vendored fonts

Every face a brand kit (`brands/*.yaml`) may name. Local files, because a render must not
touch the network (the composition contract); copied beside each page by `stage.ts`.

| File | Family, weight | Licence | Source |
|---|---|---|---|
| `poppins-latin-700-normal.woff2`, `poppins-latin-800-normal.woff2` | Poppins 700, 800 | SIL OFL 1.1 (`OFL-Poppins.txt`), Copyright 2020 The Poppins Project Authors | `@fontsource/poppins` 5.3.1 (`OFL-1.1`), jsDelivr `npm/@fontsource/poppins@5/files/` |
| `noto-sans-devanagari-devanagari-400-normal.woff2`, `-700-`, `-800-` | Noto Sans Devanagari 400, 700, 800 | SIL OFL 1.1 (`OFL-NotoSansDevanagari.txt`), Copyright 2022 The Noto Project Authors | `@fontsource/noto-sans-devanagari` 5.3.2 (`OFL-1.1`), the `devanagari` subset |
| `inter-latin-400-normal.woff2`, `inter-latin-600-normal.woff2`, `inter-latin-700-normal.woff2` | Inter 400, 600, 700 | SIL OFL 1.1 (`OFL-Inter.txt`), Copyright 2020 The Inter Project Authors | `@fontsource/inter` 5.3.1 (`OFL-1.1`), jsDelivr `npm/@fontsource/inter@5/files/` |

`OFL-*.txt` are from `github.com/google/fonts/main/ofl/<family>/OFL.txt` (fetched 2026-12-12).

Commercial use: the OFL lets the fonts be used, bundled and embedded in anything, sold
included; only the font files may not be sold on their own. A video made with them is
not covered by the licence at all ("does not apply to any document created using the
fonts"). Neither file declares a Reserved Font Name, so Fontsource's latin subsets
(a modification) may keep the family name. The files are Fontsource's latin subset:
Basic Latin and Latin-1 (accents such as é, ñ, ü). Devanagari is drawn in Noto Sans Devanagari
whatever the kit (ADR 0032): the browser through `unicode-range`, second in every stack,
libass through `\fn` on a Devanagari word. Any other script falls back to the system's
sans-serif.

To add a face: put its woff2 here, named `<family>-latin-<weight>-normal.woff2` as
Fontsource names it, with the family's licence beside it, and a row above.
