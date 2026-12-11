import { defineConfig } from "drizzle-kit";

/**
 * Migrations are generated from the schema files, which are the source of truth
 * (ADR 0008). Never hand-write a migration: run `bun run db:generate` after a schema
 * change and commit the emitted SQL.
 *
 * Both files are listed. Dropping one would not be an error drizzle reports — it
 * would quietly generate a migration DELETING that file's tables.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: [
    "./src/core/db/schema.ts",
    "./src/core/db/edits-schema.ts",
    "./src/core/db/chat-schema.ts",
    "./src/core/db/uploads-schema.ts",
    "./src/core/db/tool-schema.ts",
  ],
  out: "./drizzle",
  strict: true,
  verbose: true,
});
