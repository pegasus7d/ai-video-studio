import { defineConfig } from "drizzle-kit";

/**
 * Migrations are generated from `src/core/db/schema.ts`, which is the source of truth
 * (ADR 0008). Never hand-write a migration: run `bun run db:generate` after a schema
 * change and commit the emitted SQL.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/core/db/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
});
