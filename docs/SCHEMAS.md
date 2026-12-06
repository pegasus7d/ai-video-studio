# Schema & entity registry

*Check this file **before** defining any schema, table, IR type or stage IO shape.
If the name is already here, import it — do not define a second one.*

This is an **index, not a definition**. It records a name, who owns it and where it lives.
It deliberately does **not** restate fields: a second copy of a shape is the drift ADR 0008
and ADR 0010 exist to prevent. The owning file is always the truth.

## Rules

1. **One definition per shape.** Per ADR 0008: Drizzle tables are the source of truth for
   persisted shapes, `drizzle-zod` derives validators, types are `z.infer` or
   `typeof table.$inferSelect`. Writing an `interface` describing data in `core/db/**`,
   `core/config/**` or `stages/*/schema.ts` is a lint error from Phase 1.
2. **Claim before you write.** Add the row with status `reserved` when you start, flip it
   to `defined` when the file lands. This is what stops two parallel agents both inventing
   `Shot`.
3. **Derive, don't redeclare.** If you need a variant, derive it (`.pick()`, `.omit()`,
   `.partial()`) from the owning schema and record the derivation in the Derived-from column.
4. **Stage IO lives with its stage.** `src/stages/<kind>/schema.ts`, augmenting `StageKinds`
   from its own file. Never add a stage to a central enum — see `01-architecture.md`.
5. Phase 1: `gen:docs` should own this table, the way `gen:registry` owns the barrel
   (ADR 0003). Until then it is hand-maintained and therefore can rot — treat a mismatch
   with the code as this file being wrong, never the code.

   It *did* rot: fourteen shapes were added across one session without being claimed,
   including `ShotFacts`, which four modules now import. Rule 2 exists precisely to stop
   two agents inventing the same thing, and nothing enforced it. Generating this table
   from the exported names — the way `gen:docs` owns the provider inventory and
   `gen:diagram` owns the picture — is the fix, and it is owed.

## Core

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `Hash` | type alias | `src/core/hash.ts` | — | defined |
| `StageKinds` / `StageKind` | open interface | `src/core/stage-kinds.ts` | — | defined |
| `StageIn<K>` / `StageOut<K>` | type | `src/core/stage-kinds.ts` | `StageKinds` | defined |
| `Provider<K,P>` | interface | `src/core/provider.ts` | — | defined |
| `ProviderMeta<K>` | zod + type | `src/core/provider.ts` | — | defined |
| `Availability` | zod + type | `src/core/provider.ts` | — | defined |
| `WorkUnit<T>` / `UnitResult<T>` | type | `src/core/provider.ts` | — | defined |
| `Stage<K>` | interface | `src/core/stage.ts` | — | defined |
| `RunContext` | interface | `src/core/run-context.ts` | — | defined |
| `Backend` | zod + type | `src/core/provider.ts` | — | defined |
| `EditOp` | zod + type | `src/core/edits.ts` | — | defined |
| `Edits` | zod + type | `src/core/edits.ts` | `KenBurnsRect` | defined |
| `MOTION` / `MotionPreset` | const + type | `src/core/edits.ts` | `KenBurnsRect` | defined |
| `EditNode` | zod + type | `src/core/edit-history.ts` | `EditOp` | defined |
| `EditGraph` | zod + type | `src/core/edit-history.ts` | `EditNode` | defined |

## Persistence (ADR 0008 / ADR 0010)

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `artifacts` | drizzle table | `src/core/db/schema.ts` | — | defined |
| `stage_runs` | drizzle table | `src/core/db/schema.ts` | — | reserved |
| `run_artifacts` | drizzle table | `src/core/db/schema.ts` | — | reserved |
| `Artifact` | type | `src/core/db/schema.ts` | `typeof artifacts.$inferSelect` | defined |
| `insertArtifact` | zod | `src/core/db/schema.ts` | `createInsertSchema(artifacts)` | reserved |
| `runArtifacts` / `RunArtifact` | drizzle table | `src/core/db/schema.ts` | — | defined |
| `stageRuns` / `StageRun` | drizzle table | `src/core/db/schema.ts` | — | defined |
| `runs` / `Run` | drizzle table | `src/core/db/schema.ts` | — | defined |
| `llmCalls` / `LlmCall` | drizzle table | `src/core/db/schema.ts` | — | defined |
| `LlmCallRecord` | interface | `src/core/run-context.ts` | — | defined |
| `editNodes` / `EditNodeRow` | drizzle table | `src/core/db/edits-schema.ts` | — | defined |
| `threads` / `Thread` | drizzle table | `src/core/db/chat-schema.ts` | — | defined |
| `messages` / `Message` | drizzle table | `src/core/db/chat-schema.ts` | — | defined |
| `NewMessage` | interface | `src/core/thread-store.ts` | `messages` | defined |
| `uploads` / `UploadRow` | drizzle table | `src/core/db/uploads-schema.ts` | — | defined |
| `Upload` / `UploadKind` | interface + type | `src/api/upload-store.ts` | `uploads` | defined |
| `Attachment` | interface | `ui/src/components/composer.tsx` | mirrors `Upload` | defined |
| `UseUploads` | interface | `ui/src/lib/use-uploads.ts` | `Attachment` | defined |
| `ThreadSummary` / `UseThread` | interface | `ui/src/lib/use-thread.ts` | mirrors `Thread` | defined |
| `OpRefusal` | type | `src/shared/edit-check.ts` | — | defined |
| `Intent` | type | `src/shared/intent.ts` | `EditOp` | defined |
| `ChatMessage` | type | `src/api/chat-reply.ts` | `EditOp` | defined |
| `ChatContext` | interface | `src/api/chat-reply.ts` | `ShotFacts` | defined |
| `ShotFacts` | interface | `src/shared/edit-parse.ts` | — | defined |
| `IntentContext` | interface | `src/shared/intent.ts` | `ShotFacts` | defined |
| `TimelineLike` | interface | `src/api/edit-graph.ts` | structural subset of `Timeline` | defined |
| `AssStyle` / `CaptionMode` | type | `src/shared/ass.ts` | — | defined |
| `Line` / `LineOptions` | interface | `src/shared/ass.ts` | `CaptionCue` | defined |
| `CompositionOptions` | interface | `src/shared/composition.ts` | — | defined |
| `FixtureRequest` | interface | `src/api/fixture-dir.ts` | — | defined |
| `RunView` / `StageView` / `LiveEvent` | interface | `src/api/live.ts` | `RunEvent` | defined |
| `SpawnOptions` | interface | `src/api/supervise.ts` | — | defined |
| `LogRecord` | type | `src/api/run-log-parse.ts` | `RunEvent` | defined |
| `RedoArgs` | interface | `src/api/render-command.ts` | — | defined |
| `Reply` / `Turn` | type | `ui/src/lib/chat-types.ts` | mirrors `ChatMessage` | defined |
| `JsonSchema` | type | `src/shared/ollama.ts` | — | defined |
| `SuppliedImage` / `DescribedImage` | interface | `src/shared/image-match.ts` | — | defined |
| `Finding` / `Level` | type | `src/cli/finding.ts` | — | defined |
| `NewArtifact` | type | `src/core/db/schema.ts` | `typeof artifacts.$inferInsert` | defined |
| `Db` | type | `src/core/db/client.ts` | `BunSQLiteDatabase<schema>` | defined |
| `drizzle/*.sql` | migrations | `drizzle/` | generated from `schema.ts` | defined |
| `ArtifactIdentity` | interface | `src/core/manifest.ts` | — | defined |
| `PutArtifact` | interface | `src/core/manifest.ts` | `ArtifactIdentity` | defined |

### Split between a table and the disk

| Thing | Table | Bytes | Why |
|---|---|---|---|
| an attachment | `uploads` | `uploads/<threadId>/<kind>/<name>` | The same split the manifest makes for artifacts. A folder cannot say whether a file was attached in a conversation or dropped in by hand, and a run that used someone's photograph must be able to account for it afterwards. `path` is relative to the uploads root, so S3 is a change of root, not of schema. |

### Deliberately not persisted

| Thing | Where it lives instead | Why |
|---|---|---|
| a deleted thread | `threads.deleted_at`, a tombstone | A hard delete would erase the messages that tell `adoptRun` a run already has a conversation, and the rail would recreate it on the next poll. |

## Config (data seams)

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `Profile` | zod + type | `src/core/config/profile.schema.ts` | — | reserved |
| `Format` | zod + type | `src/core/config/format.schema.ts` | — | reserved |

Routing shape is `route:` (stage → ordered provider chain) plus `providers:` (per-id params
block validated by that provider's own `params`). See `profiles/base.yaml`.

## Timeline IR (ADR 0005) — the renderer seam

One owner, `src/core/timeline.ts`. Render providers consume these and define none of them.

| Name | Kind | Status |
|---|---|---|
| `Timeline` | zod + type | defined |
| `Canvas` | zod + type | defined |
| `Segment` | zod + type | defined |
| `Shot` | zod + type | defined |
| `KenBurnsRect` | zod + type | defined |
| `CaptionCue` | zod + type | defined |
| `AudioTrack` | zod + type | defined |
| ~~`AssetMap`~~ | — | **not a type** — inline `assets: Record<string,string>` on `Timeline`; build-two-then-generalize (ADR 0011) |

## Stage IO

Each augments `StageKinds` from its own file. `compose` is a pure stage (ADR 0005); it has
IO but no provider.

| Stage | Owning file | Status |
|---|---|---|
| `script` | `src/stages/script/schema.ts` | reserved |
| `beats` | `src/stages/beats/schema.ts` | reserved |
| `Beat` | `src/stages/beats/split.ts` (type, not a stage IO shape) | defined |
| `tts` | `src/stages/tts/schema.ts` | reserved |
| `stt` | `src/stages/stt/schema.ts` | reserved |
| `image` | `src/stages/image/schema.ts` | reserved |
| `compose` | `src/stages/compose/schema.ts` | reserved |
| `render` | `src/stages/render/schema.ts` | reserved |
| `video` | `src/stages/video/schema.ts` | reserved |
| `upscale` | `src/stages/upscale/schema.ts` | reserved |
