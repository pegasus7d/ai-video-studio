import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * The gates AGENTS.md and ADR 0008 name. Each one exists because a specific failure was
 * argued through, so the comment says which.
 */
export default tseslint.config(
  { ignores: ["node_modules/**", "sidecars/**", "compositions/**", "drizzle/**", "runs/**", "artifacts/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "test/**/*.ts"],
    languageOptions: { parserOptions: { project: "./tsconfig.json" } },
    rules: {
      // AGENTS.md: the one sanctioned narrowing cast lives in registry.providersFor().
      "@typescript-eslint/no-explicit-any": "error",
      // AGENTS.md: split per docs/07-conventions.md, never into utils.ts.
      "max-lines": ["error", { max: 200, skipBlankLines: false, skipComments: false }],
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports" }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-restricted-syntax": [
        "error",
        {
          // ADR 0003: the barrel is generated and has exactly one consumer.
          selector: "ImportDeclaration[source.value=/^@generated\\//]",
          message: "Only src/core/registry.ts may import the generated barrel (ADR 0003).",
        },
      ],
    },
  },
  {
    // The sanctioned readers of a generated barrel: each barrel's single runtime
    // consumer, and the sync test ADR 0003 names as the thing that turns a forgotten
    // registration into a CI failure — which cannot check a barrel without reading it.
    files: [
      "src/core/registry.ts", "test/core/registry-sync.test.ts",
      "src/core/tool-registry.ts", "test/core/tools-sync.test.ts",
    ],
    rules: { "no-restricted-syntax": "off" },
  },
  {
    // ADR 0008: Drizzle and Zod are the source of truth for these shapes. An `interface`
    // describing the same data is a third definition, and it will drift.
    files: ["src/core/db/**/*.ts", "src/core/config/**/*.ts", "src/stages/*/schema.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          // NOT a bare TSInterfaceDeclaration: module augmentation is required to be an
          // interface — a type alias cannot augment — and 01-architecture.md mandates
          // exactly that for the open stage set. Banning it outright would forbid the
          // mechanism the architecture is built on, so only top-level interfaces count.
          selector: ":not(TSModuleBlock) > TSInterfaceDeclaration",
          message:
            "Derive the type instead of declaring an interface here: z.infer<> or " +
            "typeof table.$inferSelect (ADR 0008). A shape defined twice drifts.",
        },
      ],
    },
  },
  {
    // The generated barrel is machine-written; holding it to hand-written style is noise.
    files: ["src/generated/**/*.ts"],
    rules: { "max-lines": "off" },
  },
);
