# 0008 One definition per shape: Drizzle and Zod, everything else derived
Status: accepted
Decision: Drizzle tables are the source of truth for persisted shapes; `drizzle-zod` derives validators; types are `z.infer` or `typeof table.$inferSelect`. Stage IO and config are Zod-first. Writing an `interface` describing data in `core/db/**`, `core/config/**` or `stages/*/schema.ts` is a lint error.
Why: A shape defined in the DB, again as a type, and again as a validator will drift apart within a few sessions. Deriving makes drift impossible rather than discouraged.
Consequence: Schema changes fail loudly on stale artifacts, because `manifest.outOf()` parses stored JSON with the stage's current `io.out` schema instead of trusting it.
