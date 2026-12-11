/**
 * Binding architecture rules (docs/01-architecture.md).
 *
 * Documentation is advisory and agents drift from it; this file is the part that fails
 * CI. Every rule here restates a seam that the design depends on — if one starts firing,
 * the right response is usually to move the code, not to relax the rule.
 */
module.exports = {
  forbidden: [
    {
      name: "core-stays-closed",
      comment:
        "src/core/ owns the three contracts and must import nothing from the rest of the " +
        "tree, or the seams stop being seams. core/registry.ts reading src/generated/ is " +
        "the single sanctioned exception (ADR 0003).",
      severity: "error",
      from: { path: "^src/core/", pathNot: "^src/core/(registry|tool-registry)\\.ts$" },
      to: { path: "^src/(stages|providers|pipeline|cli|shared|api|generated)/" },
    },
    {
      name: "only-registry-reads-generated",
      comment:
        "The barrel has exactly one runtime consumer (ADR 0003). registry-sync.test.ts " +
        "is the other reader by design: the ADR names it as the test that turns a " +
        "forgotten registration into a CI failure, which requires reading the barrel.",
      severity: "error",
      from: {
        pathNot:
          "^(src/core/(registry|tool-registry)\\.ts|" +
          "test/core/(registry-sync|tools-sync)\\.test\\.ts)$",
      },
      to: { path: "^src/generated/" },
    },
    {
      name: "pipeline-knows-no-concretes",
      comment:
        "The pipeline resolves stages and providers through the registry. Importing one " +
        "directly would make 'add a provider' a pipeline edit.",
      severity: "error",
      from: { path: "^src/pipeline/" },
      to: { path: "^src/(stages|providers)/" },
    },
    {
      name: "provider-owns-one-stage",
      comment:
        "A provider may import its OWN stage and nothing of any other. The group capture " +
        "on the path is what makes this checkable.",
      severity: "error",
      from: { path: "^src/providers/([^/]+)/" },
      to: { path: "^src/stages/", pathNot: "^src/stages/$1/" },
    },
    {
      name: "no-sibling-providers",
      comment:
        "Resolve a sibling by id through ctx.providersFor(), never by import — that is " +
        "what keeps policy providers like `hybrid` from hard-wiring a renderer (ADR 0005).",
      severity: "error",
      from: { path: "^src/providers/" },
      to: { path: "^src/providers/" },
    },
    {
      name: "stages-never-import-providers",
      comment: "Stages talk to providers through the manifest, which is data.",
      severity: "error",
      from: { path: "^src/stages/" },
      to: { path: "^src/providers/" },
    },
    {
      name: "tools-are-leaf-ward-of-api",
      comment:
        "src/tools/ is the surface a director calls; api/ and cli/ call IT. A tool that " +
        "imported a route or a command would make the dependency a cycle in waiting and " +
        "would tie the tool to one caller, when the whole point is that two callers share " +
        "it. Shared helpers a tool and a route both need belong in core/ or shared/.",
      severity: "error",
      from: { path: "^src/tools/" },
      to: { path: "^src/(api|cli|pipeline|stages|providers|generated)/" },
    },
    {
      name: "shared-may-import-core-only",
      comment: "src/shared/ is leaf-ward helpers; depending on a stage would invert that.",
      severity: "error",
      from: { path: "^src/shared/" },
      to: { path: "^src/(stages|providers|pipeline|cli|generated)/" },
    },
    {
      name: "no-circular",
      comment:
        "Runtime cycles only. A type-only cycle is erased at compile time, and the two " +
        "core contracts genuinely reference each other (a Provider takes a RunContext; a " +
        "RunContext hands back Providers). 01-architecture.md allows type-only imports, " +
        "and splitting these would add indirection to satisfy a tool rather than a design.",
      severity: "error",
      from: {},
      to: { circular: true, dependencyTypesNot: ["type-only"] },
    },
    {
      name: "no-orphans",
      comment:
        "video and upscale declare their stage kinds but have no implementation — they " +
        "route to `none`, which is a legal terminal (ADR 0014). Their schemas are reached " +
        "from the stage-kinds test, so test/ is cruised alongside src/.",
      severity: "warn",
      from: { orphan: true, pathNot: "\\.d\\.ts$" },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(node_modules|sidecars|compositions)" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "require"] },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
