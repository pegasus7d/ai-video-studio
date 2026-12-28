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
5. **A gate enforces rule 2.** `bun run schemas:check` scans every exported
   interface, type and Drizzle table under `src/` and `ui/src/` and fails if one is
   not named here. It is part of `bun run check`.

   This is a CHECK rather than a generator, and the difference is the point: the
   table records who OWNS a shape and what it DERIVES from, neither of which a
   scanner can know. The scan finds the name; a person still writes the row.

   It had already rotted when the gate went in — thirty-five shapes were unclaimed,
   `ShotFacts` among them, which four modules import. Rule 2 existed and nothing
   enforced it, which is the whole lesson.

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
| `EditOp` | zod + type | `src/core/edits.ts` | `NarratedOp` ∪ `ClipOp` | defined |
| `NarratedOp` | zod + type | `src/core/edits.ts` — the ops on a narrated film: its shots, plus blocks placed in film time | — | defined |
| `ShotOp` | type | `src/core/edits.ts` | `NarratedOp` (all but `overlay`) | defined |
| `ClipOp` / `ClipOpInput` / `Slot` | zod + type | `src/core/clip-ops.ts` — the nine ops on a footage film's clips (S7); `Slot` names a picture-in-picture position | `Transition` | defined |
| `Vocabulary` | type | `src/core/decision.ts` — which op set the decision schema offers (`shots` \| `clips`) | — | defined |
| `BlockManifest` | zod + type | `src/core/block.ts` | `compositions/blocks/<id>/block.yaml` (ADR 0022) | defined |
| `BlockVariable` | zod + type | `src/core/block.ts` | `BlockManifest` | defined |
| `Block` | type | `src/core/block.ts` | `BlockManifest` + `block.html` | defined |
| `BrandKit` | zod + type | `src/shared/brand.ts` | `brands/<id>.yaml`: a channel's name, colours, faces, caption style (ADR 0028 branch `look`) | defined |
| `Edits` | zod + type | `src/core/edits.ts` | `KenBurnsRect` | defined |
| `MOTION` / `MotionPreset` | const + type | `src/core/edits.ts` | `KenBurnsRect`; a `motion` op's optional `push` (0.01–0.5 of the frame) scales a preset's travel via `pushed()` | defined |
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
| `llmCalls` / `LlmCall` reader+writer | functions | `src/core/llm-log.ts` | `llmCalls` | defined |
| `editNodes` / `EditNodeRow` | drizzle table | `src/core/db/edits-schema.ts` | — | defined |
| `threads` / `Thread` | drizzle table | `src/core/db/chat-schema.ts` | — | defined |
| `messages` / `Message` | drizzle table | `src/core/db/chat-schema.ts` | — | defined |
| `NewMessage` | interface | `src/core/thread-store.ts` | `messages` | defined |
| `uploads` / `UploadRow` | drizzle table | `src/core/db/uploads-schema.ts` | — | defined |
| `Upload` | interface | `src/api/upload-store.ts` | `uploads` | defined |
| `UploadKind` / `KINDS` | type + const | `src/api/upload-kinds.ts` | — | defined |
| `StopDeps` | interface | `src/api/stop-run.ts` | — | defined |
| `Attachment` | interface | `ui/src/components/composer.tsx` | mirrors `Upload` | defined |
| `UseUploads` | interface | `ui/src/lib/use-uploads.ts` | `Attachment` | defined |
| `ThreadSummary` / `UseThread` | interface | `ui/src/lib/use-thread.ts` | mirrors `Thread` | defined |
| `OpRefusal` | type | `src/shared/edit-check.ts` | — | defined |
| `FilmFacts` | type | `src/shared/edit-check.ts` | canvas + `Block` map a block op is checked against | defined |
| `Intent` | type | `src/shared/intent.ts` | `EditOp` | defined |
| `AnimateWords` | type | `src/shared/animate-intent.ts` | `AnimateLevel` — a level, the opening, or one shot, from a sentence (ADR 0027) | defined |
| `ChatMessage` | type | `src/api/chat-reply.ts` | `EditOp` | defined |
| `Shape` | type | `src/shared/shape-intent.ts` | the format ids `short` / `long` | defined |
| `ChatContext` | interface | `src/api/chat-reply.ts` | `ShotFacts` | defined |
| `ShotFacts` | interface | `src/shared/edit-parse.ts` | — | defined |
| `IntentContext` | interface | `src/shared/intent.ts` | `ShotFacts` | defined |
| `TimelineLike` | interface | `src/api/edit-graph.ts` | structural subset of `Timeline` | defined |
| `AssStyle` / `CaptionMode` | type | `src/shared/ass.ts` | — | defined |
| `Line` / `LineOptions` | interface | `src/shared/ass.ts` | `CaptionCue` | defined |
| `CaptionLine` | interface | `src/shared/composition/caption-lines.ts` | `CaptionCue` | defined |
| `CaptionPreset` | type | `src/shared/composition/caption-presets.ts` | `BrandKit.captions.style`: pop, pill, plate — drawn alike by libass and the browser | defined |
| `RoundBox` | interface | `src/shared/composition/caption-presets.ts` | a pill or plate, canvas px, with its corner radius | defined |
| `PlacedWord` | type | `src/shared/composition/caption-presets.ts` | `CaptionCue` + x, width, baseline from the caption face's advances | defined |
| `PlacedGroup` | interface | `src/shared/composition/caption-presets.ts` | a 2-4 word group laid out: size, words, pills, plate | defined |
| `PlacedCaptions` | interface | `src/shared/composition/caption-presets.ts` | every `PlacedGroup` of a film + the face's `FontMetrics` | defined |
| `FontMetrics` | interface | `src/shared/font-metrics.ts` | a vendored woff2's advances and win/hhea/cap metrics, in em | defined |
| `CompositionOptions` | interface | `src/shared/composition.ts` | — | defined |
| `ShotPlan` | interface | `src/shared/composition/v2-motion.ts` | a `ShotV2` placed in film time, with its transition hold | defined |
| `Placed` | interface | `src/shared/composition/v2-motion.ts` | an `Element` placed in film time | defined |
| `Rect` | type | `src/shared/composition/transform.ts` | `KenBurnsRect` | defined |
| `FrameSource` / `FrameSink` | interface | `src/shared/frame-loop.ts` | — | defined |
| `FrameLoopOptions` | interface | `src/shared/frame-loop.ts` | `FrameSource` + `FrameSink` | defined |
| `CompositionPage` / `OpenOptions` | interface | `src/shared/browser-page.ts` | `FrameSource` | defined |
| `PipedProcess` | interface | `src/core/spawn-pipe.ts` | — | defined |
| `FixtureRequest` | interface | `src/api/fixture-dir.ts` | — | defined |
| `RunView` / `StageView` / `LiveEvent` | interface | `src/api/live.ts` | `RunEvent` | defined |
| `SpawnOptions` | interface | `src/api/spawn-run.ts` | — | defined |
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

## Agents (ADR 0016, `docs/plans/01-agents.md`)

An agent's instruction is its source code: markdown in `agents/<id>/`, not a string
literal in `src/`. The pack hash is what makes editing an instruction invalidate the
artifacts the old wording produced.

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `VariableSpec` | zod + type | `src/core/prompt.ts` | — | defined |
| `PromptTemplate` | zod + type | `src/core/prompt.ts` | `VariableSpec` | defined |
| `ComposedPrompt` | interface | `src/core/prompt.ts` | `PromptTemplate` | defined |
| `AgentModel` | zod | `src/core/agent-pack.ts` | — | defined |
| `AgentPackFront` | zod | `src/core/agent-pack.ts` | `VariableSpec` | defined |
| `AgentPack` | interface | `src/core/agent-pack.ts` | `AgentPackFront` + `PromptTemplate` | defined |
| `Provider.identity()` | contract method | `src/core/provider.ts` | folded into `paramsHash` | defined |
| `AgentKinds` / `Agent<K>` / `AgentMeta` | — | `src/core/agent.ts` | — | reserved (A2) |
| `AgentBudget` / `ToolName` / `AgentTools` | — | `src/core/agent.ts` | — | reserved (A2) |
| `InvokeOptions` / `InvokeResult` | — | `src/core/agent-run.ts` | — | reserved (A2) |
| `Ask` / `Refuse` | — | `src/core/agent.ts` | — | reserved (A2) |
| `EvalCase` / `EvalResult` | — | `src/core/agent-eval.ts` | — | reserved (A2) |
| `EvalResult` (scripts) / `EvalScore` / `FailureKind` / `Spread` / `Baseline` | interface + type | `scripts/eval-record.ts` | — | defined (plan 07 S1; the A2 `EvalResult` above is a separate, unbuilt reservation) |
| `Corpus` / `RunOptions` | interface | `scripts/eval-corpora.ts` | `EvalScore` | defined (plan 07 S1) |
| `EditRunOptions` / `Give` | interface + type | `scripts/eval-editor.ts` | — | defined (plan 07 S1) |
| `EditCase` / `EditOpLike` / `OracleAnswer` | interface | `evals/edit/cases.ts` | — | defined (plan 07 S1) |
| `OrchestrateCase` / `EndState` / `OrchestrateOracle` | interface | `evals/orchestrate/cases.ts` | a task judged on the film as staged; stagings per reference answer | defined (plan 07 S9) |
| `agentCalls` / `AgentCall` | drizzle table | `src/core/db/agents-schema.ts` | — | reserved (A3) |
| `agentSteps` / `AgentStep` | drizzle table | `src/core/db/agents-schema.ts` | — | reserved (A3) |
| `REFUSALS` | const | `src/shared/edit-check.ts` | `OpRefusal` | reserved (A1) |

## Film check (`docs/plans/03-direction.md`)

The first thing in this project that measures its own output. Thresholds live in
one object so the spec and the check cannot disagree; when `Direction` lands they
become its defaults.

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `FilmRule` | zod + type | `src/shared/film-check/rules.ts` | — | defined |
| `FilmLevel` | zod + type | `src/shared/film-check/rules.ts` | — | defined |
| `FilmFinding` | zod + type | `src/shared/film-check/rules.ts` | `FilmRule` + `FilmLevel` | defined |
| `Zone` | interface | `src/shared/composition/caption-zone.ts` | canvas + `CaptionTrack.placement` + character frames; read by v2 and `caption_over_narrator` | defined |
| `Evidence` | zod + type | `src/shared/film-check/rules.ts` | `passed / failed / not_run` per rule (plan 07 S2) | defined |
| `EvidenceState` | type | `ui/src/components/film-check.tsx` | mirrors `Evidence` for the card | defined |
| `THRESHOLDS` | const | `src/shared/film-check/rules.ts` | becomes `Direction`'s defaults | defined |
| `Direction` | zod + type | `src/core/direction.ts` | — | reserved (D2) |
| `FilmReport` | zod + type | `src/shared/film-check/rules.ts` | `FilmFinding` | reserved (D1b) |

## Pipeline and kernel

The plan/lease/run/reduce loop and the things it hands around. None of these are
persisted: they are the shapes of a run in memory.

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `RunOptions` | interface | `src/pipeline/run.ts` | — | defined |
| `RunResult` | interface | `src/pipeline/run.ts` | — | defined |
| `RunFailure` | interface | `src/pipeline/run.ts` | — | defined |
| `RunEvent` | union | `src/pipeline/run.ts` | — | defined |
| `ContextInput` / `ContextHooks` | interface | `src/pipeline/context.ts` | `RunContext` | defined |
| `PersistTarget` | interface | `src/pipeline/persist.ts` | `ArtifactIdentity` | defined |
| `Runner` | interface | `src/pipeline/resolve.ts` | `Provider` | defined |
| `GovernorOptions` / `LeaseHooks` | interface | `src/core/governor.ts` | — | defined |
| `AnyProvider` | type | `src/generated/registry.ts` | `Provider` — generated, never hand-edited | defined |
| `Tool` | interface | `src/core/tool.ts` | zod `input`/`output` per tool | defined |
| `ToolMeta` | interface | `src/core/tool.ts` | — the gates read `mutates`, `approval`, `costs` | defined |
| `ToolCost` | type | `src/core/tool.ts` | `ms` or `minutes`; decides whether a person is asked | defined |
| `ToolContext` | interface | `src/core/tool.ts` | what the caller knows and the tool does not | defined |
| `ToolResult` | type | `src/core/tool.ts` | a value or a typed refusal — tools never throw at a caller | defined |
| `ToolRefusalCode` | type | `src/core/tool.ts` | `ToolResult` | defined |
| `ToolBudget` | interface | `src/core/tool.ts` | how many minutes-costing calls are left; the loop's stop | defined |
| `ComposeOut` | interface | `src/core/timeline-read.ts` | the compose artifact's `out`, inline or by path | defined |
| `VideoProbe` | interface | `src/shared/video-probe.ts` | ffprobe's JSON — the file, not the Timeline | defined |
| `RenderCheck` | zod + type | `src/shared/render-verify.ts` | — (plan 07 S2) | defined |
| `RenderExpectation` | interface | `src/shared/render-verify.ts` | `Timeline.canvas` + its length and audio | defined |
| `RenderVerdict` | interface | `src/shared/render-verify.ts` | `RenderCheck` × `Evidence` | defined |
| `Box` | interface | `src/shared/pixel-check/findings.ts` | canvas px, as the page draws it (plan 07 S3) | defined |
| `TextUnit` | interface | `src/shared/pixel-check/findings.ts` | one text element measured in the page | defined |
| `PixelSample` | interface | `src/shared/pixel-check/findings.ts` | `TextUnit[]` at one moment | defined |
| `PixelOptions` | interface | `src/shared/pixel-check/check.ts` | — | defined |
| `LookResult` | interface | `src/shared/pixel-check/look.ts` | `Box` | defined |
| `Loudness` | interface | `src/shared/video-probe.ts` | `volumedetect` stderr; catches a silent film | defined |
| `RunRequest` | interface | `src/core/tool.ts` | the brief a tool hands its caller; not a command line | defined |
| `ContextOptions` | interface | `src/api/tool-context.ts` | what the server adds to a tool's brief | defined |
| `ThreadGroup` | interface | `ui/src/lib/thread-groups.ts` | `ThreadSummary` — dated buckets for the rail | defined |
| `toolCalls` / `ToolCallRow` | drizzle table | `src/core/db/tool-schema.ts` | every call a director made, refusals included; `why` (S10) the model's one-sentence reason; a `reply` row is the turn's answer | defined |
| `ToolCallIn` / `ToolCall` | interface | `src/core/tool-log.ts` | `toolCalls` — values at the boundary, JSON in the table | defined |
| `ToolCallRecord` | interface | `src/core/tool.ts` | what `runTool` hands `ctx.onCall`; becomes a `ToolCallIn` | defined |
| `TraceToolsOptions` | interface | `src/cli/trace-tools.ts` | — reads `toolCalls` for one turn | defined |
| `Answer` | type | `src/core/agent-run.ts` | a tool call, a question, a look (loop v2), or done | defined |
| `DirectOptions` | interface | `src/core/agent-run.ts` | one turn of the local loop | defined |
| `DirectResult` | interface | `src/core/agent-goal.ts` (re-exported by `agent-run.ts`) | how a turn ended, with the measure before/after | defined (plan 07 S9) |
| `Repair` | type | `src/core/agent-run.ts` | code fixing a slip in a tool's args before it judges them | defined (plan 07 S9) |
| `Goal` / `Measured` | interface | `src/core/agent-goal.ts` | a measure code computes for a turn; lower is better, `blocking` is the P0 part | defined (plan 07 S9) |
| `LocalModelOptions` | interface | `src/shared/local-director.ts` | joins `decisionSchema` to `chat`; never throws | defined |
| `DoorInput` / `DoorDecision` | interface | `src/api/editor-door.ts` | whether a vague instruction reaches the editor | defined |
| `DirectorRequest` | interface | `src/api/run-director.ts` | one turn of the editor, from the chat | defined |
| `LiveTurn` | interface | `src/api/director-turns.ts` | a turn in flight, in memory; the durable copy is `tool_calls` (S10: its events, live) | defined |
| `TurnEvent` | type | `src/api/director-turns.ts` | one `tool_calls` row as stream events, AG-UI names (`RUN_STARTED`, `REASONING_MESSAGE_CONTENT`, `TOOL_CALL_*`, `CUSTOM` run, `RUN_FINISHED`); derived from rows by `src/api/turn-events.ts` | defined (plan 07 S10) |
| `ShotLike` | interface | `src/shared/film-check/fixes.ts` | the two fields a fix needs from a `Shot` | defined |
| `CanvasLike` | interface | `src/shared/film-check/fixes.ts` | width/height: `move_imperceptible`'s floor is in px, so its fix's `push` depends on the frame | defined |
| `Plan` / `Pass` | interface | `src/cli/review.ts` | one review pass: its ops and what it cannot fix | defined |
| `Verdict` | interface | `src/cli/review.ts` | whether the counts fell, so whether to keep going | defined |
| `Film` / `Comparison` | interface | `src/cli/compare.ts` | two runs' findings, and whether it got better | defined |
| `Breach` | interface | `src/core/pack-rules.ts` | a stage agent's output against its own pack's prohibitions | defined |
| `Direction` / `Look` | zod | `src/core/direction.ts` | the film's look as numbers; defaults ARE today's behaviour | defined |
| `RecordCall` | type | `src/shared/era.ts` | where a pre-run model call is written down | defined |
| `ChatFacts` / `ChatTurn` / `ChatRun` | interface | `src/api/chat-debug.ts` | one chat's turns, the runs it started (`RunView`) and its problems — `avs chat`, `GET /api/threads/:id/debug` | defined |
| `RunFacts` | interface | `src/cli/explain.ts` | everything that explains one film, gathered in one place | defined |
| `TimelineFacts` | interface | `src/cli/timeline.ts` | one run's stages, units and model calls, joined for a step-by-step view | defined |
| `TimelineStep` | interface | `src/cli/timeline-steps.ts` | one line of `avs timeline`: what ran, when, how long, and the command for its detail | defined |
| `TurnCallFact` | interface | `src/cli/timeline-steps.ts` | a director tool call as `avs timeline` shows it | defined |
| `RunOrigin` | interface | `src/cli/timeline-steps.ts` | where a re-render came from: parent run, edit node, instruction, turn | defined |
| `TimelineOptions` | interface | `src/cli/timeline.ts` | `avs timeline`'s flags | defined |
| `Answered` | interface | `src/api/answered.ts` | what an intent DOES, apart from how the route answers | defined |
| `AnyTool` | type | `src/core/tool.ts` | `Tool` with its parameters erased; `erase()` is the one cast | defined |

## Helpers

`src/shared/**` and `src/core/sidecar.ts`. Option bags and small value types, listed
here so the next person finds the owner instead of writing a second one.

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `CommandOptions` / `CommandResult` | interface | `src/core/sidecar.ts` | — | defined |
| `TrackJob` | interface | `src/shared/track-sidecar.ts` | what one analysis provider tells the shared sidecar runner (script, stage, ext, env, job) | defined |
| `HandSummary` | interface | `src/shared/tracks-summary.ts` | `LandmarkTracks` — share measured, spans in view, reach moments (`read_tracks`) | defined |
| `ClipCheck` | type | `src/shared/edit-check.ts` — a clip-op batch accepted with its film, or refused with a code | `ClipRefusalCode` | defined |
| `ClipRefusalCode` | type | `src/shared/clip-film.ts` — stable codes a clip op is refused with | — | defined |
| `Range` / `Ranges` | type | `src/shared/clip-words.ts` — source ranges `cut_words` removes, or why it cannot | `Word` | defined |
| `Baked` / `ParticleParams` / `PathPoint` / `Hands` | interface + type | `src/shared/bake/particles.ts` | the particle bake (S13, ADR 0025): followed point per frame + params in, positions per frame + layer per particle + first push out | defined |
| `ClipAnalysis` | type | `src/shared/effects.ts` | per clip, the `landmarks`/`matte`/`camera` paths an `effect` binds to, and the clip's size as seen (where on the canvas it is drawn) (`ComposeIn.analysis`) | defined |
| `M3` | type | `src/shared/camera-path.ts` | a 3×3 homography over fractions of the frame; what a `CameraPath` frame carries (S14) | defined |
| `MatteCoverage` | interface | `src/shared/film-check/effects.ts` | `MatteOut` — fps + per-frame coverage, what `matte_flicker` reads | defined |
| `JsonlOptions` / `SidecarEvent` | interface + union | `src/core/sidecar.ts` | — | defined |
| `ChatOptions` | interface | `src/shared/ollama.ts` | `JsonSchema` | defined |
| `GroundingOptions` / `GroundedReviseOptions` | interface | `src/shared/grounding.ts` | — | defined |
| `SectionPrompt` | interface | `src/shared/script-prompts.ts` | — | defined |
| `SectionsInput` | interface | `src/shared/write-sections.ts` | `SectionPrompt` | defined |
| `Brief` | interface | `src/cli/apply-brief.ts` | — | defined |
| `KenBurnsOptions` | interface | `src/shared/kenburns.ts` | `KenBurnsRect` | defined |
| `RenderArgsOptions` | interface | `src/shared/ffmpeg.ts` | `Timeline` | defined |
| `BedOptions` | interface | `src/shared/music-bed.ts` | `MusicIn` | defined |
| `Mood` | Zod enum | `src/shared/mood.ts` | — the words qwen may pick for the music (ADR 0035) | defined |
| `LibrarySound` / `SoundAsk` / `SoundCue` | type + Zod union + interface | `src/shared/sounds.ts` | — a sound of the library, what a sound is, and where a film wants it (ADR 0055) | defined |
| `SoundFacts` | interface | `src/shared/sound-check.ts` | — | defined |
| `FfmpegBin` | interface | `src/shared/ffmpeg-bin.ts` | — | defined |
| `EmbeddingMatch` / `ReuseOptions` | interface | `src/shared/image-match.ts` | `SuppliedImage` | defined |
| `Split` | interface | `src/shared/split-notes.ts` | — | defined |
| `Rgb` | interface | `src/shared/png.ts` | — | defined |
| `WavSpec` | interface | `src/shared/wav.ts` | — | defined |
| `ComposeBeat` / `ComposeInput` | interface | `src/stages/compose/input.ts` (re-exported by `build.ts`) | upstream artifacts | defined |
| `ClipWords` | interface | `src/shared/clip-intent.ts` | clip ops read from a sentence without a model, and what was left | defined |
| `FootageAsk` | type | `src/api/footage-ask.ts` | what a message with clips attached is: a film, a question or a refusal | defined |
| `EditTurn` | interface | `src/api/edit-turn.ts` | one instruction on the film a chat stands on | defined |
| `Below` | interface | `ui/src/components/starters.tsx` | what the composer lends the chips under it | defined |
| `Clip`, `Pinned` | interface | `src/shared/clip-film.ts` | a footage film as the sequence of clips and overlays the ops edit | defined |
| `ClipSpan` | type | `src/shared/clip-intent.ts` | how long a clip plays, from where in its source, and which part is alive (`LiveClip`) | defined |
| `TurnReply` | interface | `ui/src/components/turn-stream.tsx` | a director turn's `RUN_FINISHED` result, as the browser reads it | defined |
| `FootageInput` | interface | `src/stages/compose/footage.ts` | `ComposeIn.clips` from `IngestOut` (ADR 0023) | defined |
| `DemoInput` | interface | `src/stages/compose/demo.ts` | narration words + `CaptureEvents` steps (plan 07 S8) | defined |
| `Point` | interface | `src/shared/demo-zoom.ts` | a fraction of the frame, as `ElementFrame` | defined |
| `TimedWord` | interface | `src/shared/sync-points.ts` | `SttOut.words[number]` | defined |
| `CaptureStep` / `CaptureEvents` | zod + type | `src/shared/capture.ts` | the `capture` tool's script and its events file (plan 07 S8) | defined |
| `OcrWord` | interface | `src/shared/ocr.ts` | one tesseract.js word, box as fractions (plan 07 S8) | defined |
| `LocateResult` / `Pick` | type | `src/shared/locate.ts` | an `OcrWord` id chosen, or a question | defined |
| `Placement` | interface | `src/shared/footage.ts` | a `VideoElement` at its film time (plan 07 S6) | defined |
| `Footage` | interface | `src/shared/footage.ts` | the frames extracted for a Timeline's `Placement`s | defined |
| `ColourMatch` | interface | `src/shared/cinemagraph.ts` | per-channel gain and offset taking an i2v clip's colour to its still's (ADR 0030) | defined |
| `AlignedPrompt` | interface | `src/shared/image-prompt-check.ts` | one narration line's image description after count check and repair (quality plan 2) | defined |
| `Problem` / `PictureAnswer` / `PictureVerdict` | zod + type | `src/shared/picture-check.ts` | what the picture judge answered, and the problems code found in it (ADR 0036) | defined |
| `Judged` / `JudgeStillsOptions` | type / interface | `src/shared/judge-stills.ts` | `PictureVerdict`; what the draw-look-draw-again loop is given | defined |
| `LookOptions` | interface | `src/shared/ollama-look.ts` | one question to a vision model: pictures, prompt, schema (from `ChatOptions`) | defined |
| `StillJob` | interface | `src/shared/image-sidecar.ts` | one line of `sidecars/mlx_image.py`'s stdin, for both MLX image models | defined |

## CLI and UI

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `RunLog` | interface | `src/cli/run-log.ts` | `RunEvent` | defined |
| `FilmDiff` / `Cell` | interface | `src/cli/film-diff.ts` | two rendered files: framemd5 + ffmpeg `ssim` (`avs diff`, plan 07 S6) | defined |
| `parseFlags` | function | `src/cli/flags.ts` | — | defined |
| `TraceOptions` | interface | `src/cli/trace.ts` | — | defined |
| `StageStatus` | type | `src/api/live.ts` | — | defined |
| `Frame` | interface | `ui/src/lib/use-frames.ts` | — | defined |
| `EditGraphView` / `GraphNode` / `StageResult` | interface | `ui/src/lib/edit-types.ts` | mirrors `EditNode` | defined |

## Config (data seams)

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `Profile` | zod + type | `src/core/config/profile.schema.ts` | — | reserved |
| `Captions` | zod + type | `src/core/config/profile.schema.ts` | `on` \| `off`: whether a film draws its captions; `off` unless asked for | defined |
| `AnimateLevel` | zod + type | `src/core/config/profile.schema.ts` | `off` \| `hero` \| `all`: how much of a film is image-to-video (ADR 0027) | defined |
| `PictureToAnimate` | interface | `src/shared/animate.ts` | a picture the animate level would animate: its clip's owner beat, number, beats, and whether a mark forces it (ADR 0030) | defined |
| `Series` | type | `src/shared/series.ts` | `series/<id>/series.yaml` checked, its pictures as absolute paths, and a hash of all of it (ADR 0043) | defined |
| `Opening` | zod | `src/core/opening.ts` | what a film of a series opens with: the intro, this episode's title card and the hook's length (ADR 0052) | defined |
| `AttachedSeries` | type | `src/api/attached-series.ts` | a chat message's pictures as a `Series` file, or why they cannot be one | defined |
| `VoiceInfo` | interface | `src/shared/voice-list.ts` | a voice on offer: its name, what it sounds like, its language and its tool (ADR 0051) | defined |
| `Feeling` / `Emotion` | type | `src/shared/feeling.ts` | how one line is said: what the speaker feels, how strongly, and a sound before the words (ADR 0053); in `TtsIn`, `BeatsOut` and `DialogueShot` | defined |
| `Acting` / `ActedVoice` | interface | `src/shared/acted-voice.ts` | a voice tool that shows feeling: its voices with their seeds, and a `Feeling` as its own control (ADR 0053) | defined |
| `CastOp` / `CastRow` | interface | `src/shared/cast.ts` | one change to the cast, and one character's or the narrator's voices and style, from `Series` (ADR 0051) | defined |
| `CastSaid` | type | `src/shared/cast-intent.ts` | a change to the cast in plain words, as a `CastOp` or a refusal | defined |
| `CastLine` | interface | `src/cli/cast-check.ts` | one line of a film: the voice from `BeatsOut` against the one in `TtsOut` | defined |
| `CastOptions` | interface | `src/api/cast.ts` | where the cast routes read and keep: temp folders in tests | defined |
| `CastView` / `CastVoice` / `Language` | interface + type | `ui/src/lib/cast-types.ts` | mirrors `CastRow` and `VoiceInfo` as `GET /api/cast` answers them | defined |
| `Channel` | type | `src/shared/channel/channel.ts` | zod: the YouTube channel, from `channel.yaml` (ADR 0057) | defined |
| `EpisodeFolder` | interface | `src/shared/channel/episode-folder.ts` | a finished episode on disk: its film, words, thumbnail and plan | defined |
| `PublishText` / `Chapter` | interface | `src/shared/channel/publish-text.ts` | the words of an episode's `youtube.md` | defined |
| `PlanScene` / `PlanLine` | interface | `src/shared/channel/plan-tables.ts` | the tables of an episode's plan | defined |
| `Short` / `ShortsFile` / `ShortChange` / `ShortEdit` | type | `src/shared/shorts/shorts-file.ts` | zod: one Short and the `shorts.yaml` that holds three; a change is part of a `Short` | defined |
| `Heard` / `Gap` | interface | `src/shared/shorts/moments.ts` | a word Whisper heard in the film, and the quiet between two | defined |
| `Window` / `Piece` / `Framed` | interface | `src/shared/shorts/reframe.ts`, `src/shared/shorts/cut-args.ts` | the upright window of a shot, a stretch of the film in frames, and both together | defined |
| `FindFaces` | type | `src/shared/shorts/faces.ts` | where the faces and people are at some seconds of a film; a stand-in in tests | defined |
| `Made` / `MakeDeps` | interface | `src/shared/shorts/make-short.ts` | what was measured on a finished Short, and what making one needs | defined |
| `ShortsDeps` / `ShortsOptions` | interface | `src/cli/shorts-command.ts`, `src/api/shorts.ts` | where the command and the routes read, and stand-ins for tests | defined |
| `YouTube` / `Write` / `Query` / `Fetch` | interface + type | `src/shared/youtube/api.ts` | the three things done with YouTube (read, report, send), and one change with its plain words | defined |
| `Door` / `Ran` | interface | `src/shared/youtube/door.ts` | signed in, signed out or made up; and what one confirmed or dry run gave | defined |
| `SignInState` | type | `src/shared/youtube/sign-in.ts` | whether there is a client file and a key; never the key | defined |
| `Video` | interface | `src/shared/youtube/videos.ts` | a video as YouTube lists it, with whether it is a Short | defined |
| `Pack` / `What` / `Published` / `PublishOptions` | interface + type | `src/shared/youtube/publish.ts` | what goes up, from `EpisodeFolder` or `Short`; `published.json`; and who may see it | defined |
| `Playlist` / `PlaylistOp` | interface + type | `src/shared/youtube/playlists.ts` | a playlist, and zod: one change to it | defined |
| `TidyPlan` / `Saved` / `Changed` | interface + type | `src/shared/youtube/tidy.ts` | which Shorts stay and go, the list saved first, and how far it came | defined |
| `Stats` | interface | `src/shared/youtube/stats.ts` | YouTube's numbers for one video | defined |
| `YouTubeDeps` / `YouTubeOptions` | interface | `src/cli/youtube-command.ts`, `src/api/youtube.ts` | which channel and which `Door` the command and the routes use | defined |
| `ChannelView` / `PackView` / `PlaylistView` / `VideoRow` / `TidyView` / `StatsView` / `ShortView` / `ShortsView` | interface | `ui/src/lib/channel-types.ts` | mirrors what `src/api/youtube.ts` and `src/api/shorts.ts` answer | defined |
| `PaintedRun` | type | `src/api/painted-run.ts` | a chat request for a painted film, ready to start, or why not | defined |
| `PlannedShot` | interface | `src/shared/h3-prompt.ts` | one shot as the brain plans it, before it is an H3 prompt (ADR 0043) | defined |
| `Spoken` | interface | `src/shared/h3-prompt.ts` | what an H3 shot says and where its speaker looks, in a film whose characters talk (ADR 0044) | defined |
| `DialogueScript` | zod + type | `src/shared/dialogue.ts` | the brain's scenes of shots, one character and at most one line each (ADR 0044) | defined |
| `DialogueShot` | interface | `src/shared/dialogue.ts` | one of them as an H3 prompt, its pictures and its speaker's voice | defined |
| `Cut` | interface | `src/shared/speech.ts` | a talking clip cut to its line: its frames, its `Span`, and whose voice is heard (ADR 0054) | defined |
| `Span` | interface | `src/shared/speech.ts` | from when to when a line is heard in a clip | defined |
| `PromptItem` | type | `src/shared/image-prompt-reply.ts` | one line's picture description in the shot designer's reply | defined |
| `Format` | zod + type | `src/core/config/format.schema.ts` | — | reserved |

Routing shape is `route:` (stage → ordered provider chain) plus `providers:` (per-id params
block validated by that provider's own `params`). See `profiles/base.yaml`.

## Timeline IR (ADR 0005, ADR 0017) — the renderer seam

`src/core/timeline.ts` owns `Timeline` (the union on `version`), `TimelineV2` and
`parseTimeline`, and re-exports v1. v1's shapes live in `src/core/timeline-v1.ts` and v2's
parts in `src/core/timeline-elements.ts` — split only so v2 can reuse v1's primitives
without an import cycle. Render providers consume these and define none of them.

| Name | Kind | Owning file | Status |
|---|---|---|---|
| `Timeline` | zod + type | `timeline.ts` — `TimelineV1 \| TimelineV2` | defined |
| `TimelineV1` | zod + type | `timeline-v1.ts` — unchanged since before v2 | defined |
| `TimelineV2` | zod + type | `timeline.ts` | defined |
| `Canvas` | zod + type | `timeline-v1.ts` | defined |
| `Segment` | zod + type | `timeline-v1.ts` | defined |
| `Shot` | zod + type | `timeline-v1.ts` | defined |
| `KenBurnsRect` | zod + type | `timeline-v1.ts` | defined |
| `CaptionCue` | zod + type | `timeline-v1.ts` | defined |
| `AudioTrack` | zod + type | `timeline-v1.ts` | defined |
| `ElementFrame` | zod + type | `timeline-elements.ts` — a normalised box on the canvas (not `Frame`: the UI owns that name) | defined |
| `Ease`, `Tween` | zod (+ type) | `timeline-elements.ts` | defined |
| `ImageElement`, `TextElement`, `SolidElement`, `VideoElement`, `BlockElement`, `Element` | zod (+ type for `Element`) | `timeline-elements.ts` | defined |
| `Transition` | zod + type | `timeline-elements.ts` | defined |
| `CharacterElement` | zod | `timeline-elements.ts` — `base` + `characterFields` from `timeline-character.ts` (plan 07 S11) | defined |
| `Gesture` (`GESTURES`) | zod + type | `timeline-character.ts` — the closed list the shot designer picks from | defined |
| `CaptionTrack` | zod + type | `timeline-elements.ts` — v1's `CaptionCue[]` plus style | defined |
| `ShotV2` | zod + type | `timeline-elements.ts` — the base track | defined |
| `SegmentV2` | zod + type | `timeline-elements.ts` — base track + `overlays: Element[]` | defined |
| `AudioTrackV2` | zod + type | `timeline-elements.ts` — `AudioTrack` + in/out, fades, `linkId` | defined |
| `MouthLevel`, `MouthKey` | type | `src/shared/mouth-track.ts` — a mouth track is `MouthKey[]`, change points | defined |
| `Rig`, `SvgRig`, `LottieRig` | type | `src/shared/character/rig.ts` — `characters/<id>/rig.yaml` loaded and checked against its drawing | defined |
| `Requirement` | type | `timeline-upgrade.ts` — what a renderer must draw; computed, never stored | defined |
| `Source`, `Word` | zod + type | `timeline.ts` — a time-based asset's length, sound and transcript (`TimelineV2.sources`, S7) | defined |
| `LiveClip` | interface | `src/shared/dead-time.ts` | a clip's place in its source, and the part of it that is not dead time | defined |
| `Measured` | object | `src/core/timeline.ts` | what `ingest` heard and saw in a clip: its loudness, where it is spoken in, where anything happens | defined |
| ~~`Overlay`~~ | — | **not a type** — an overlay is an `Element` in `SegmentV2.overlays`; a second name for the same shape is drift |
| ~~`AssetMap`~~ | — | **not a type** — inline `assets: Record<string,string>` on `Timeline`; build-two-then-generalize (ADR 0011) |

## Stage IO

Each augments `StageKinds` from its own file. `compose` is a pure stage (ADR 0005); it has
IO but no provider.

| Stage | Owning file | Status |
|---|---|---|
| `script` | `src/stages/script/schema.ts` | reserved |
| `beats` | `src/stages/beats/schema.ts` | reserved |
| `Beat` | `src/stages/beats/split.ts` (type, not a stage IO shape) | defined |
| `SplitOptions` | `src/stages/beats/split.ts` (how many beats to end up with) | defined |
| `tts` | `src/stages/tts/schema.ts` | reserved |
| `stt` | `src/stages/stt/schema.ts` | reserved |
| `image` | `src/stages/image/schema.ts` | reserved |
| `compose` | `src/stages/compose/schema.ts` | reserved |
| `music` | `src/stages/music/schema.ts` | defined |
| `sfx` (`SfxIn`, `SfxOut`) | `src/stages/sfx/schema.ts` — one sound in (`SoundAsk`); its file, length and measured loudness out (ADR 0055) | defined |
| `lipsync` (`LipsyncIn`, `LipsyncOut`) | `src/stages/lipsync/schema.ts` — one beat's mouth track and the rig it is for (plan 07 S11) | defined |
| `render` | `src/stages/render/schema.ts` | reserved |
| `video` (`VideoIn`, `VideoOut`) | `src/stages/video/schema.ts` — one animated picture's still, locked-camera prompt and longest shot in, or an H3 prompt and its reference pictures; a silent seamless loop, ms/frame and peak GB out, or a painted shot with its sound and its exact `frames` (ADR 0027, 0030, 0043) | defined |
| `motion` (`MotionIn`, `MotionOut`) | `src/stages/motion/schema.ts` — one picture's number and description in; whether something in it moves on its own, and what, out (ADR 0030 addendum) | defined |
| `judge` (`JudgeIn`, `JudgeOut`) | `src/stages/judge/schema.ts` — one still or clip frame and what it was asked to show in; `PictureVerdict` out (ADR 0036) | defined |
| `upscale` | `src/stages/upscale/schema.ts` | reserved |
| `ingest` | `src/stages/ingest/schema.ts` — a supplied clip's name + sha256 in; ffprobe's reading and the clip's copy out (ADR 0023) | defined |
| `shots` (`ShotsIn`, `ShotsOut`) | `src/stages/shots/schema.ts` re-exports `src/shared/tracks.ts` — one clip in (`ClipIn`); abutting shots, each optionally `resumes` an earlier one (plan 07 S12) | defined |
| `landmarks` (`LandmarksIn`, `LandmarksOut`) | `src/stages/landmarks/schema.ts` re-exports `src/shared/tracks.ts` — one clip in; the tracks file's path, share measured, load ms, peak GB out (S12) | defined |
| `matte` (`MatteIn`, `MatteOut`) | `src/stages/matte/schema.ts` re-exports `src/shared/tracks.ts` — one clip in; a grey FFV1 mask video and per-frame coverage out (S12) | defined |
| `TrackFrame`, `LandmarkTracks` | `src/shared/tracks.ts` — the file a `landmarks` artifact points at; an `unresolved` frame carries no hand, by refinement | defined |
| `camera` (`CameraIn`, `CameraOut`) | `src/stages/camera/schema.ts` re-exports `src/shared/tracks.ts` — one clip in; the camera path file, share locked, load ms, peak GB out (S14) | defined |
| `CameraFrame`, `CameraPath` | `src/shared/tracks.ts` — the file a `camera` artifact points at: per sampled frame an anchor->frame homography in fractions of the frame, or `unresolved` with the reason, by refinement | defined |
| `transcribe` | `src/stages/transcribe/schema.ts` — an ingested clip with sound in; its words, in source time, out (S7) | defined |

## Recipes (ADR 0045)

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `RecipeOp` | zod + type | `src/core/recipe.ts` | what the chat and the hand can change about a recipe: `set`, `tool`, `off`, `on`, `wire`, `unwire`, and for nodes `add-node`, `remove-node`, `rename` (ADR 0049). A recipe itself is a `Profile` | defined |
| `Folded` | type | `src/core/recipe.ts` | `Profile` after ops, or the op refused and why | defined |
| `RunNode` / `NodeInput` | interface | `src/core/recipe-nodes.ts` | a recipe's node (one a kind from `route`, plus the ones under `nodes:`) and one resolved wire: where it comes from and the input it fills (ADR 0049) | defined |
| `AddNode` | interface | `src/core/recipe-node-ops.ts` | what `add-node` is given: a kind or a node to copy, the node to go after, a name, tools | defined |
| `Medium` | type | `src/core/medium.ts` | what flows along a wire: picture, clip or sound. The same word a dropped-in workflow's slots are typed by | defined |
| `PlainSetting` | interface | `src/core/plain-settings.ts` | a tool setting in a person's words: label and one line of help | defined |
| `WorkflowIn` / `WorkflowOut` | zod | `src/stages/workflow/schema.ts` | one thing for a dropped-in workflow to work on (a file and its medium), and the same kind of thing back under its kind's own field name (ADR 0049) | defined |
| `RecipeGraph` / `RecipeNode` / `GraphWire` / `GraphSettings` | interface | `src/core/recipe-graph.ts` | a `Profile` and the registry, as the page draws them; kept nowhere | defined |
| `Working` / `Recorded` / `Done` | interface + type | `src/core/thread-recipe.ts` | a thread's base recipe with its `RecipeOp` messages folded; the answer to keeping ops, and to saving or picking | defined |
| `OpAbout` | interface | `src/core/thread-recipe.ts` | kept beside each `RecipeOp`: the node a setting's tool works for, and what the setting was | defined |
| `Asked` | interface | `ui/src/lib/workflow-open.ts` | the run, and the step of it, a film in the chat asked the Workflow panel to show | defined |
| `RecipeSaid` | type | `src/shared/recipe-intent.ts` | `RecipeOp`s, a save or a pick, read from plain words; or a recipe change that cannot be made, with the reason | defined |
| `Estimate` | interface | `src/shared/estimate.ts` | a `Profile`'s Colab minutes and units for a film's length, and whether to ask | defined |
| `RecipeAnswer` / `ForRun` | interface + type | `src/api/chat-recipe.ts` | the chat's reply to a recipe change; the recipe a run from a thread takes, or the `Estimate` to ask about | defined |
| `Diagnosis` | interface | `src/shared/diagnose.ts` | a failed node in one plain line, and the `RecipeOp`s that would fix it | defined |
| `RecipesOptions` | interface | `src/api/recipes.ts` | where the recipe routes read: a temp db and folder in tests | defined |
| `RecipeView` / `NodeTrace` / `SettingSchema` | interface | `ui/src/lib/recipe-types.ts` | mirrors `RecipeGraph`, `RecipeOp` and the answer of `GET /api/runs/:id/trace` | defined |
| `NodeStatus` | type | `ui/src/lib/graph-layout.ts` | `StageStatus` plus `off` (the recipe's) and `reused` | defined |
| `UseRecipe` | interface | `ui/src/lib/use-recipe.ts` | `RecipeView` and the three things the hand can do to it | defined |
| `Step` / `StepStatus` | interface + type | `ui/src/lib/steps.ts` | a `RecipeNode` and its helpers' `StageView`s as one plain-named step with one line of status | defined |
| `Said` | interface | `src/cli/recipe-command.ts` | what `avs recipe` and `avs graph` print, and their exit code | defined |
| `Slot` / `WorkflowSlots` / `Shot` / `ApiGraph` / `SlotValues` | interface + type + zod | `src/shared/comfy-import.ts` | a dropped-in ComfyUI workflow's places for a film's things, typed picture, clip or sound; what a shot brings to them (ADR 0045, milestone 2) | defined |
| `ObjectInfo` | type | `src/shared/comfy-ui-to-api.ts` | a ComfyUI server's node list, as `GET /object_info` answers | defined |

## Episodes (ADR 0056)

| Name | Kind | Owning file | Derived from | Status |
|---|---|---|---|---|
| `Episode` / `EpisodeScene` / `EpisodeShot` | zod + type | `src/shared/episode.ts` | an episode's plan, `episodes/<id>/episode.yaml`: scenes, and a table of shots in each | defined |
| `EpisodeOp` / `EpisodeFolded` / `EpisodeChanged` | zod + types | `src/shared/episode-ops.ts` | what the panel, the chat, the CLI and a director can change about an `Episode`; the plan after ops, or why not; the same once written | defined |
| `PlanProblem` | interface | `src/shared/episode-check.ts` | what is wrong with an `EpisodeScene` before anything is made | defined |
| `SceneBrief` | zod + type | `src/shared/episode-scene.ts` | an `EpisodeScene` with its speakers and picture files resolved: the story its run is made from | defined |
| `EpisodePrompt` | interface | `src/shared/episode-prompt.ts` | an `EpisodeShot` as H3 is told it | defined |
| `SceneState` / `EpisodePlaces` | interface | `src/shared/episode-make.ts` | a scene and the newest film of its plan; where plans and films are kept | defined |
| `SceneChecked` (`CheckOut`) / `CheckIn` / `SceneFinding` / `Placed` | zod + type | `src/shared/scene-checked.ts` | what the `check` stage (`src/stages/check/schema.ts`) knows of a finished scene, and the join reads | defined |
| `Fault` | interface | `src/shared/film-measure.ts` | a frozen, black or silent stretch, as ffmpeg measured it | defined |
| `Take` / `Wanted` | interface | `src/shared/take-pick.ts` | one take of a line as Whisper heard it, and what the line needs | defined |
| `Part` / `JoinFiles` / `Joined` | interface | `src/shared/episode-join.ts` | one piece of the film; the intro and the cards; the joined film with its chapters and faults | defined |
| `EpisodeSaid` | type | `src/shared/episode-intent.ts` | `EpisodeOp`s, or making, joining, showing, approving, read from plain words | defined |
| `Act` / `EpisodeOptions` | type + interface | `src/api/episode-act.ts` | the answer to making a scene or joining: started, refused, or the `Estimate` to agree to; where the routes read | defined |
| `EpisodeView` / `EpisodeSceneView` / `EpisodeShotView` / `EpisodeFinding` | interface | `ui/src/lib/episode-types.ts` | mirrors `GET /api/episodes/:id` | defined |
