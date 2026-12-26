import { readFile } from "node:fs/promises";
import { cosine, embed } from "@shared/ollama-embed.ts";
import type { DescribedImage, SuppliedImage } from "@shared/image-match.ts";

/**
 * The person's own pictures, laid across a film's beats.
 *
 * Attached images are the film, not candidates for it. run_mxkcsqwb scored five
 * rocket photographs against ten beats, found every cosine under 0.62, and spent
 * seventeen minutes generating ten images instead. So here nothing is scored out:
 * every image is used, in order, and a beat is generated only when the person asked
 * for more images than they gave.
 *
 * - fewer images than beats: each is held across neighbouring beats (compose moves
 *   each beat differently, so a held picture does not sit still);
 * - more images than beats: neighbouring images share a beat (compose gives each its
 *   own shot inside it).
 */

/** Per beat, the images it shows, in order. An empty list means: generate this beat. */
export function spreadImages(images: ReadonlyArray<string>, beats: number, generate = 0): string[][] {
  const photoBeats = images.length === 0 ? 0 : Math.max(1, beats - Math.max(0, generate));
  const plan: string[][] = Array.from({ length: beats }, () => []);
  // The photo beats, evenly spaced from the first: the film opens on the person's picture.
  const at = Array.from({ length: Math.min(photoBeats, beats) }, (_, k) => Math.floor((k * beats) / photoBeats));
  const share = (n: number, parts: number, k: number): number => Math.floor(n / parts) + (k < n % parts ? 1 : 0);

  if (images.length >= at.length) {
    let next = 0;
    for (const [k, beat] of at.entries()) {
      const take = share(images.length, at.length, k);
      plan[beat] = images.slice(next, next + take);
      next += take;
    }
    return plan;
  }
  let k = 0;
  for (const [i, image] of images.entries()) {
    for (let n = share(at.length, images.length, i); n > 0; n--) plan[at[k++] ?? 0] = [image];
  }
  return plan;
}

/**
 * The images in story order: each goes where in the film it fits best (the beat it is
 * most similar to), ties in their own order. It ORDERS; it never rejects — a picture
 * that matches nothing is still the person's picture.
 */
export function orderBySimilarity(
  images: ReadonlyArray<{ path: string; vector: number[] }>,
  beats: ReadonlyArray<number[]>,
  similarity: (a: number[], b: number[]) => number,
): string[] {
  const placed = images.map((image, i) => {
    let best = 0;
    let bestScore = -Infinity;
    for (const [b, beat] of beats.entries()) {
      const score = similarity(image.vector, beat);
      if (score > bestScore) { best = b; bestScore = score; }
    }
    return { path: image.path, best, i };
  });
  return placed.sort((a, b) => a.best - b.best || a.i - b.i).map((p) => p.path);
}

/** A sidecar `.txt` beside an image describes it better than its filename can. */
export async function describe(images: ReadonlyArray<SuppliedImage>): Promise<DescribedImage[]> {
  return Promise.all(images.map(async (image) => {
    const sidecar = image.path.replace(/\.[^.]+$/u, ".txt");
    const text = await readFile(sidecar, "utf8").catch(() => "");
    return {
      ...image,
      description: text.trim() !== "" ? text.trim() : image.keys.join(" "),
    };
  }));
}

/**
 * The attached images in story order: by meaning when embeddings are on and Ollama
 * answers, else by filename. Upload names say nothing (`image-0004-1ba6.png`), which
 * is why meaning is worth asking — but never worth failing a run over.
 */
export async function storyOrder(
  supplied: ReadonlyArray<SuppliedImage>, prompts: ReadonlyArray<string>,
  params: { match: string; embedModel: string }, signal: AbortSignal,
): Promise<string[]> {
  const byName = supplied.map((s) => s.path);
  if (params.match !== "embedding") return byName;
  try {
    const described = await describe(supplied);
    const v = await embed(params.embedModel, [...described.map((d) => d.description), ...prompts], signal);
    const images = described.map((d, i) => ({ path: d.path, vector: v[i] ?? [] }));
    return orderBySimilarity(images, prompts.map((_, i) => v[described.length + i] ?? []), cosine);
  } catch {
    return byName;
  }
}
