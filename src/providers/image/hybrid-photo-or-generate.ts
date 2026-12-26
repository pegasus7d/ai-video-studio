import { readdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider, type UnitResult, type WorkUnit } from "@core/provider.ts";
import type { StageIn, StageOut } from "@core/stage-kinds.ts";
import { cosine, embed } from "@shared/ollama-embed.ts";
import {
  bestByEmbedding, keysFor, matchImage, type SuppliedImage,
} from "@shared/image-match.ts";
import { judgeFor } from "@shared/judge-for.ts";
import { judgeStills } from "@shared/judge-stills.ts";
import { describe, spreadImages, storyOrder } from "@shared/spread-images.ts";
import "@stages/image/schema.ts";

/**
 * Photographs where identity matters, generated images everywhere else.
 *
 * A diffusion model cannot produce a specific person — asked for Spider-Man it gives a
 * generic figure — but it is good at a rain-slick street at night. So each beat is
 * routed by whether it names someone a supplied photograph covers.
 *
 * This is the POLICY PROVIDER pattern ADR 0005 describes: it dispatches to siblings by
 * id through ctx.providersFor() and never imports one, because importing a sibling
 * would hard-wire the choice the profile is supposed to make.
 */
const IMAGE_EXT = /\.(png|jpe?g|webp|avif)$/iu;

export default defineProvider<"image", {
  dir: string; photoProvider: string; generateProvider: string;
  match: "lexical" | "embedding"; embedModel: string; threshold: number;
  reusePenalty: number; useAll: boolean; generate: number;
  judgeProvider: string; retries: number; judgeBatch: number;
}>({
  meta: {
    id: "hybrid/photo-or-generate", stage: "image", backend: "mock",
    // The work happens in whichever sibling it delegates to; this provider holds
    // nothing itself, so the Governor leases on the sibling's own meta.
    // 1.5.0: the place behind a 3D subject is not judged for the subject (ADR 0037).
    // 1.4.0: a generated still is judged and drawn again when it is wrong (ADR 0036).
    // 1.3.0: useAll — attached images are all used, in story order; none is scored out.
    // 1.2.0: the delegate now receives the profile's params, so its output changes.
    // 1.1.0: the reuse penalty changed WHICH image a beat gets. artifactId hashes
    // providerVersion, so leaving this at 1.0.0 let a run after the fix reuse images
    // chosen before it — the duplicate peter-parker survived the fix that removed it.
    // Behaviour changes here must bump this; params alone do not cover logic.
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.9, version: "1.5.0",
  },
  params: z.strictObject({
    dir: z.string().default(""),
    photoProvider: z.string().default("local/folder"),
    generateProvider: z.string().default("mlx/flux2-klein"),
    /**
     * lexical matches filenames against the beat text — free, deterministic, and the
     * documented fallback tier. embedding compares meanings, so "a lonely figure on a
     * rooftop" can find peter-parker.jpg with no name in common.
     */
    match: z.enum(["lexical", "embedding"]).default("lexical"),
    embedModel: z.string().default("nomic-embed-text"),
    /** Cosine floor. Short phrases embed close together, so too low routes everything
     *  to photographs; 0.6 is a starting point, not a measured optimum. */
    threshold: z.number().min(0).max(1).default(0.6),
    /**
     * Subtracted from an image's cosine for each beat that already used it. Without it
     * every beat is scored alone and the strongest portrait wins repeatedly: a real run
     * put peter-parker.jpg in three of fourteen shots at 0.66, 0.64 and 0.62. At 0.05 a
     * photo survives one repeat if it is clearly the best and is handed to the generator
     * by the third. Set 0 to score every beat independently again.
     */
    reusePenalty: z.number().min(0).max(1).default(0.05),
    /**
     * The person attached these images to the message, so they ARE the film: every one
     * is used, spread across the beats (`spread-images.ts`), and the match only orders
     * them. Set by the brief (`apply-brief.ts`), never by a profile.
     */
    useAll: z.boolean().default(false),
    /** With useAll: how many beats the person asked to be generated beyond their images. */
    generate: z.number().int().min(0).default(0),
    /** Looks at each generated still (ADR 0036); "" is no look. Photographs are never judged. */
    judgeProvider: z.string().default(""),
    /** Most times a bad still is drawn again: a new seed, then a reworded prompt. */
    retries: z.number().int().min(0).default(2),
    /** Stills drawn between looks: a kill costs at most this many, each look two model loads. */
    judgeBatch: z.number().int().positive().default(16),
  }),

  async isAvailable() {
    return { ok: true };
  },

  async *run(units, params, ctx) {
    if (units.length === 0) return;

    const supplied = await readSupplied(params.dir);
    const siblings = ctx.providersFor("image");
    const photo = siblings.find((p) => p.meta.id === params.photoProvider);
    const generate = siblings.find((p) => p.meta.id === params.generateProvider);

    // Partition once, then run each group as ONE batch. ADR 0004 forbids swapping
    // models per unit, so alternating photo/generate unit by unit is not an option.
    const forPhoto: WorkUnit<StageIn<"image">>[] = [];
    const forGenerate: WorkUnit<StageIn<"image">>[] = [];
    const assign: Record<string, string[]> = {};

    if (params.useAll && supplied.length > 0) {
      const ordered = await storyOrder(supplied, units.map((u) => u.input.prompt), params, ctx.signal);
      const plan = spreadImages(ordered, units.length, params.generate);
      for (const [i, unit] of units.entries()) {
        const images = plan[i] ?? [];
        if (images.length === 0) { forGenerate.push(unit); continue; }
        assign[unit.unitId] = images;
        forPhoto.push(unit);
      }
    } else if (params.match === "embedding" && supplied.length > 0) {
      const described = await describe(supplied);
      const vectors = await embed(
        params.embedModel,
        [...described.map((d) => d.description), ...units.map((u) => u.input.prompt)],
        ctx.signal,
      );
      const imageVectors = described.map((image, i) => ({ image, vector: vectors[i] ?? [] }));

      // How many beats have already spent each photograph, so the next beat prefers a
      // different one. Scoring each beat independently is what let one portrait win
      // three times in a fourteen-shot run.
      const used = new Map<string, number>();
      for (const [i, unit] of units.entries()) {
        const hit = bestByEmbedding(
          vectors[described.length + i] ?? [], imageVectors, cosine, params.threshold,
          { used, reusePenalty: params.reusePenalty },
        );
        if (hit === undefined) forGenerate.push(unit);
        else {
          used.set(hit.image.path, (used.get(hit.image.path) ?? 0) + 1);
          assign[unit.unitId] = [hit.image.path];
          forPhoto.push(unit);
          const repeat = hit.raw === hit.score ? "" : ` after ${hit.raw.toFixed(2)}`;
          ctx.report(unit.unitId, `photo ${basename(hit.image.path)} (${hit.score.toFixed(2)}${repeat})`);
        }
      }
    } else {
      const spent = new Set<string>();
      for (const unit of units) {
        const hit = matchImage(unit.input.prompt, supplied, spent);
        if (hit === undefined) forGenerate.push(unit);
        else {
          spent.add(hit.path);
          assign[unit.unitId] = [hit.path];
          forPhoto.push(unit);
        }
      }
    }
    // No photos is a normal film, not an error: the general profiles name no folder, so
    // a run with nothing attached generates every image — and says so, once.
    ctx.report("-", supplied.length === 0
      ? `no photos attached to this run: generating all ${forGenerate.length} images`
      : params.useAll
        ? `using your ${supplied.length} image${supplied.length === 1 ? "" : "s"}, generating ${forGenerate.length}`
        : `${forPhoto.length} from photos, ${forGenerate.length} generated (${params.match})`);

    for (const [group, provider, id] of [
      [forPhoto, photo, params.photoProvider],
      [forGenerate, generate, params.generateProvider],
    ] as const) {
      if (group.length === 0) continue;
      if (provider === undefined) {
        for (const unit of group) {
          yield { unitId: unit.unitId, ok: false, error: `${id} is not a registered image provider` };
        }
        continue;
      }
      // The profile's own block for the delegate, THEN this router's overrides. Passing
      // `{}` here meant a profile could set genScale or steps on mlx/flux2-klein and the
      // sidecar would never see them: images came out at full canvas size whatever the
      // profile said.
      const sub = provider.params.parse({
        ...ctx.paramsFor(id),
        ...(id === params.photoProvider ? { dir: params.dir, assign } : {}),
      });
      const draw = (batch: ReadonlyArray<(typeof group)[number]>): AsyncIterable<UnitResult<StageOut<"image">>> => provider.run(batch, sub, ctx);
      const judge = id === params.photoProvider ? undefined : await judgeFor(params.judgeProvider, ctx);
      yield* judge === undefined ? draw(group) : judgeStills(group, { generate: draw, ...judge,
        note: (unitId, message) => ctx.report(unitId, message), retries: params.retries, batch: params.judgeBatch });
    }
  },
});

async function readSupplied(dir: string): Promise<SuppliedImage[]> {
  if (dir === "") return [];
  const root = resolve(dir);
  const files = await readdir(root).catch(() => []);
  return files
    .filter((f) => IMAGE_EXT.test(f))
    .sort()
    .map((f) => ({ path: join(root, f), keys: keysFor(f) }));
}

