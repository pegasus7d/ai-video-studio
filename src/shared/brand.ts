import { existsSync, readdirSync, readFileSync } from "node:fs";
import { hashBytes } from "@core/hash.ts";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

/**
 * A channel's look in one file (`brands/<id>.yaml`): its name, five colours, three
 * faces and its caption style. The browser renderer reads the kit its profile names
 * (`providers.browser/hyperframes.brand`); a channel swaps the file, never the code.
 *
 * Colours are roles, not hues: `highlight` is the spoken word's pill or colour, `accent` a tag or
 * a mark, `paper` a card, `ink` text on paper, `muted` a skeleton bar or a rule. Faces
 * are families vendored in `compositions/fonts/` (OFL, licences beside them); a kit
 * naming one that is not there fails here, by name, not as a fallback face in a render.
 */
const hex = z.string().regex(/^#[0-9a-f]{6}$/iu, "a colour is #rrggbb");
const Face = z.strictObject({ family: z.string().min(1), weight: z.number().int().min(100).max(900) });

export const BrandKit = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/u),
  /** Drawn by `brand-plate`; text only, so no logo file is needed to swap a channel. */
  name: z.string().min(1).max(24),
  colours: z.strictObject({ highlight: hex, accent: hex, paper: hex, ink: hex, muted: hex }),
  fonts: z.strictObject({ caption: Face, heading: Face, body: Face }),
  /**
   * The caption style of a film whose track chose none (every v1 film, a v2 `plain` track).
   * `pop`, `pill` and `plate` are the presets both renderers draw alike (caption-presets.ts).
   */
  captions: z.strictObject({ style: z.enum(["plain", "karaoke", "pop", "pill", "plate"]) }),
});
export type BrandKit = z.infer<typeof BrandKit>;

export const BRANDS_DIR = "brands";
export const FONTS_DIR = join("compositions", "fonts");
export const DEFAULT_BRAND = "neutral";

/** The vendored file of one face: Fontsource's latin subset, named as Fontsource names it. */
export const fontFile = (f: z.infer<typeof Face>): string => `${f.family.toLowerCase()}-latin-${f.weight}-normal.woff2`;

/**
 * The face for a Devanagari word, whatever the kit (ADR 0032). The kits' faces are latin
 * subsets, so without it Chrome and libass each pick a system face — two different ones.
 * Fontsource's devanagari subset of Noto Sans Devanagari 5.3.2 (OFL), three weights.
 */
export const DEVANAGARI = {
  family: "Noto Sans Devanagari",
  weights: [400, 700, 800],
  range: "U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B09",
} as const;
/** Its file nearest a weight (the kit's 600 draws Devanagari at 700). */
export const devanagariFile = (weight: number): string => {
  const w = DEVANAGARI.weights.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  return `noto-sans-devanagari-devanagari-${w}-normal.woff2`;
};

export function loadBrand(id = DEFAULT_BRAND, root = BRANDS_DIR, fonts = FONTS_DIR): BrandKit {
  const path = join(root, `${id}.yaml`);
  if (!existsSync(path)) throw new Error(`no brand kit "${id}" (${path})`);
  const kit = BrandKit.parse(parse(readFileSync(path, "utf8")));
  if (kit.id !== id) throw new Error(`brand kit ${path} declares id "${kit.id}"; the file name is the id`);
  for (const [role, face] of Object.entries(kit.fonts)) {
    if (!existsSync(join(fonts, fontFile(face)))) {
      throw new Error(`brand kit "${id}": its ${role} face ${face.family} ${face.weight} is not vendored in ${fonts}/ (${fontFile(face)})`);
    }
  }
  return kit;
}

/** The kit's faces, once each. */
export const brandFaces = (kit: BrandKit) => [...new Map(Object.values(kit.fonts).map((f) => [fontFile(f), f])).values()];

/**
 * The kit in a page: @font-face for its faces (served from `vendor/fonts/`), its
 * colours and faces as CSS variables, its name for `brand-plate`, and each face's load
 * pushed onto `window.__loading`, which the page opener awaits before the first frame.
 */
export function brandHead(kit: BrandKit): string {
  const faces = brandFaces(kit);
  const v = (role: keyof BrandKit["fonts"]) => `--brand-${role}-font: "${kit.fonts[role].family}", "${DEVANAGARI.family}", ui-sans-serif, sans-serif; --brand-${role}-weight: ${kit.fonts[role].weight};`;
  return `
    <style>
${faces.map((f) => `      @font-face { font-family: "${f.family}"; font-weight: ${f.weight}; font-style: normal; src: url("vendor/fonts/${fontFile(f)}") format("woff2"); }`).join("\n")}
${DEVANAGARI.weights.map((w) => `      @font-face { font-family: "${DEVANAGARI.family}"; font-weight: ${w}; font-style: normal; src: url("vendor/fonts/${devanagariFile(w)}") format("woff2"); unicode-range: ${DEVANAGARI.range}; }`).join("\n")}
      :root { ${Object.entries(kit.colours).map(([k, c]) => `--brand-${k}: ${c};`).join(" ")}
              ${v("caption")} ${v("heading")} ${v("body")} }
    </style>
    <script>
      window.__brand = ${JSON.stringify({ name: kit.name }).replace(/</gu, "\\u003c")};
      (window.__loading = window.__loading || []).push(Promise.all([${[...faces.map((f) => `document.fonts.load('${f.weight} 1em "${f.family}"')`), ...DEVANAGARI.weights.map((w) => `document.fonts.load('${w} 1em "${DEVANAGARI.family}"', "\\u0915")`)].join(", ")}]));
    </script>`;
}

/**
 * Of every file a branded page is drawn from: the kits, the faces, the timeline runtime.
 * The render stage keys on it, so a channel that edits its kit re-renders rather than
 * reusing a film drawn in the old colours (a provider param names the kit, not its contents).
 */
export function lookFilesHash(at = { brands: BRANDS_DIR, fonts: FONTS_DIR, runtime: join("compositions", "runtime", "timeline.js") }): string {
  const dir = (d: string) => (existsSync(d) ? readdirSync(d).sort().map((f) => `${f}\u0000${readFileSync(join(d, f)).toString("base64")}`) : []);
  return hashBytes([...dir(at.brands), ...dir(at.fonts), readFileSync(at.runtime, "utf8")].join("\u0000"));
}
