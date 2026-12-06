import { z } from "zod";

/**
 * Routing is data, not code (AGENTS.md). `route` maps a stage to an ordered provider
 * chain; Phase 0 takes the first entry, fallback chains arrive in Phase 1. `providers`
 * holds each provider's own params block, validated by that provider's `params` schema —
 * which is why this schema leaves the values unknown.
 */
export const Profile = z.strictObject({
  id: z.string().min(1),
  route: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)),
  providers: z.record(z.string().min(1), z.record(z.string(), z.unknown())).default({}),
});
export type Profile = z.infer<typeof Profile>;

export const Format = z.strictObject({
  id: z.string().min(1),
  canvas: z.strictObject({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
  }),
  container: z.string().default("mp4"),
});
export type Format = z.infer<typeof Format>;
