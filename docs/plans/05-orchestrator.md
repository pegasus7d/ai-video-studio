# Plan 05 — The orchestrator: one tool surface, two directors, and openness as folders

*Plan only. Nothing here is built. Supersedes the parts of `01-agents.md` that new
evidence contradicts and keeps the rest; §2 says which is which, section by section.
Assumes `03-direction.md` D1 (the film check, built) and `04-features.md` F1 (the music
bed, built). ADR numbers: 0016 is rewritten here; 0017–0019 are plan 02's, 0020 is plan
03's, so the second ADR here is 0021.*

**Written against:** commit `8081f62`; `src/core/{agent-pack,prompt,provider,governor,
edits,edit-history,edit-store}.ts`; `src/pipeline/{run,resolve}.ts`; `src/shared/{ollama,
edit-check,intent}.ts`; `src/shared/film-check/{rules,timeline,captions}.ts`;
`src/api/{chat,chat-reply,submit-edit,spawn-run,live,render-command}.ts`;
`src/cli/{index,redo-command,check-film-command,trace,usage}.ts`; `scripts/{agents,
agents-check,conventions,gen-provider,gen-stage}.ts`; `agents/{narrator,shot-designer}/
AGENT.md`; `scripts/experiments/agent-ops-eval{,2,3}.ts`; `docs/experiments.md`;
`~/Desktop/hyperframes-reference` (`skills/hyperframes/SKILL.md`, `skills/hyperframes-cli/
SKILL.md`, `packages/cli/src/commands/`); `~/Desktop/openmotion-reference` (`src/mcp/`,
`skills/openmotion-director/SKILL.md`, `library/design/skills/`, `src/entrypoints/api.ts`).
Every path and symbol named below was opened; where a claim is unmeasured it says so.

---

## 0. The decision in one paragraph

Build the **tool surface first**, as typed values in `src/tools/` with a generated barrel,
exposed three ways from one definition — a TypeScript function, an `avs tool <name>`
verb, and a JSON schema the caller reads — and let **two directors** drive it: the **host
agent** (Claude Code, reading `agents/director/AGENT.md` exactly as it reads HyperFrames'
`SKILL.md`, holding its own loop) and the **local 7B** (qwen2.5:7b-instruct, offered a
closed enum of the same tools by a loop that *code* holds, with a progress measure and a
hard budget). They differ in who holds the loop, how many tools are offered at once, and
whether the tool schema must be flat and enum-constrained; they share every tool, every
validation, every trace row, and the rule that **a render needs a person's yes**. The
pipeline stays a content-addressed DAG that no model runs inside: a director changes
*inputs* — an edit node, a `--set`, a topic — never the loop at `src/pipeline/run.ts:89`,
so every director decision is a hashed input and a repeated one is a cache hit. Two kinds
of agent exist and have different rules: a **stage agent** (narrator, shot-designer) lives
inside a provider's `run()` and its pack hash reaches `artifactId`; a **director agent**
(editor, reviewer) lives *between* runs and its pack hash deliberately does not. Openness
is a folder: `agents/<id>/` is discovered at run time and gated at build time, like
`profiles/`; a tool is one generated file and nothing in `src/core/` is edited for either.
The shipped default is the local director, so the product works with nothing attached;
the host is how a person gets frontier judgement today, at the host's cost, not the
pipeline's — and that is stated as a premise change in ADR 0021 rather than slipped in.

---

## 1. The evidence, verified, and what changed since plan 01

Plan 01 was written against `8acb995` and round one of the agent-ops eval. Since then:
rounds two and three (15 %, 85 %), A0 and A1 landed (packs, the prompt manager,
`identity()`, `agents:check`), the film check landed (D1), the music stage landed (F1),
and both reference products were read as *products* rather than as skill formats. The
rows below are what the design has to answer. Where the coordinator's brief was slightly
off, the verified figure is given.

| Fact | Verified where | Consequence |
|---|---|---|
| **Neither reference product calls a model to orchestrate.** HyperFrames: `anthropic\|openai` hits are OAuth usage billing (`utils/harnessUsage.ts`), host-agent detection (`telemetry/agent_runtime.ts`) and a comment. OpenMotion: exactly three files — `src/auth/oauth21.ts`, `src/mcp/tool-dispatcher.ts`, `src/mcp/resources.ts` — all plumbing; its `model-gateway.ts` is an AIGC *media* gateway (`submitTask`/`pollTask`), not an orchestrator | both checkouts, grep | the orchestrator in both is the **host** model. Their quality is a frontier model plus a sharp tool surface plus markdown |
| HyperFrames is Apache-2.0; `skills/hyperframes/SKILL.md` is 80 lines: a 12-rule numbered contract, "Keep it editable", a **"Work loop"** in English, "What to read". The `hyperframes-cli` skill names **eight** verbs (browser, check, events, history, lint, preview, render, snapshot); the main skill names twelve (adds memory, usage, timeline, media-treatment, init, catch-up, capture); `packages/cli/src/commands/` holds dozens | `skills/*/SKILL.md`, `packages/cli/src/commands/` | the agent-facing surface is a *curated* subset of the CLI, chosen by the skill. Ours will be ten tools over a CLI that has more commands |
| OpenMotion is Apache-2.0; 25 MCP tools (counted in `src/mcp/`), **158** folders under `library/design/skills/` (brief said ~160), nine top-level skills; `openmotion-director/SKILL.md` is 67 lines, mostly Chinese prose on narrative judgement; `getSkill` in `src/entrypoints/api.ts` calls `loadLibrarySkills(runtimeRoot)` — skills are **discovered at run time**, tools are **registered in code** (`tool-dispatcher.ts`, `shared/phase1-tools.ts`) | both files | the split we copy: **data is discovered, code is registered**. §5 |
| No `src/agents/`, no Agent type, no loop, no tool surface in this repo | `ls src` | 01's A2–A6 are unbuilt; this plan replaces them |
| `agents/narrator/AGENT.md`, `agents/shot-designer/AGENT.md` exist: front matter (`id, kind, description, model, variables, references, rules, snippets`), `# System`/`# User`, `hash`; loaded by `loadPack()` from exactly `providers/script/ollama-qwen.ts` and `providers/beats/ollama-qwen-beats.ts`; no `tools:`, no capabilities | `src/core/agent-pack.ts`, the two providers | the pack format is live and hashed; what it lacks is tools and a caller other than a provider |
| `compose()` throws on an undeclared or unsupplied variable and on a turn variable in `# System`; `agents:check` enforces the same over `agents/` | `src/core/prompt.ts`, `scripts/agents.ts` | keep; extend the gate, do not rewrite it |
| `Provider.identity()` → `paramsHashFor()` → `paramsHash` → `artifactId` | `src/core/provider.ts`, `src/pipeline/resolve.ts:97-111`, `test/pipeline/identity.test.ts` | stage-agent caching is solved. Director caching is a *different* question (§8) |
| `llm_calls` carries `instruction_hash`, `prompt_hash`; `avs trace --llm [--full]`, `avs diff-prompts` work | `src/core/db/schema.ts`, `src/cli/trace.ts`, `src/cli/prompt-diff.ts` | the recording plumbing exists for stage agents; `llm_calls.run_id` is NOT NULL, so a director turn with no run yet cannot use it as-is (§7.4) |
| The pipeline is `for (const [seq, stage] of topoSort(allStages()).entries())` with `isFresh` per unit, a Governor lease per provider, persist per unit, `force` for `redo` | `src/pipeline/run.ts:89-195` | untouched by this plan. Not one line |
| Five edit ops; `checkOp` returns three codes (`no-such-shot`, `shorter-than-narration`, `would-empty-video`); nodes are `hash(parent, op)` with an `evidence` column defaulting to `"unknown"`; `submitEdit` folds a node path and spawns `avs redo compose` | `src/core/edits.ts`, `src/shared/edit-check.ts`, `src/core/db/edits-schema.ts`, `src/api/submit-edit.ts` | the director's *only* write path into a film already exists and is validated. `evidence` was built for exactly this |
| The film check: `rules.ts`, `timeline.ts` (`checkTimeline(timeline)`), `captions.ts`; **no `composition.ts`** yet (plan 03 designed one); `compose.run()` reports the first eight findings as `stage:note`s; `avs check-film [--run] [--json]`; `GET /runs/:id/film-check` | `src/shared/film-check/`, `src/stages/compose/stage.ts:89`, `src/cli/check-film-command.ts`, `src/api/chat.ts:59` | the progress measure for a loop exists. **`timelineOf()` is implemented twice** (`chat.ts`, `check-film-command.ts`) — the first tool deletes one |
| The agent-ops eval: 30 % → 15 % → 85 % on one corpus, one model; round two's failure was **paralysis** (16/20 empty, `{"ops": []}` satisfied the schema); round three's fix was *doing nothing is inexpressible* plus four worked examples | `docs/experiments.md`, `agent-ops-eval3.ts` (script removed 2026-12-26, see git history) | termination must be a schema property and a code rule, not an instruction. §7.3 |
| `JsonSchema` (`src/shared/ollama.ts`) has `enum`, no `anyOf`, no `maxItems`; eval3 wrote `maxItems: 3` in a literal and it never typechecked because `scripts/` is outside `tsconfig.include` (`["src","test","plopfile.ts"]`) | `tsconfig.json`, `src/shared/ollama.ts` | add `maxItems` to the type; the local director's schema is flat by necessity |
| zod is 4.6.7 and ships `z.toJSONSchema()` | `node_modules/zod/package.json` | the host-facing schema is derived, not hand-written |
| `chat()` sets no `num_ctx`; the model's context length is 32 768 but Ollama's runtime default is smaller and version-dependent — **unmeasured here** | `src/shared/ollama.ts`, `ollama show` | a director prompt (catalogue + rules + examples) can be silently truncated. Experiment §13.1 before anything else |
| Local models on this machine: `qwen2.5:7b-instruct` (4.7 GB), `nomic-embed-text`; also `glm-5:cloud`, an Ollama **cloud** alias, unused by any profile | `ollama list` | the local director is qwen 7B. The cloud alias is an API and is out by the premise; it would be a `quality-paid` profile, never a default (memory note, 2026-12-06) |
| 16 GB, Governor budget 11 GB, qwen 4.8 + FLUX 6.5 = 11.3 > 11 | `sysctl hw.memsize`, `src/core/governor.ts`, ADR 0006 | a local director must be evicted before a render spawns. §8.3 |
| 1076 + 76 tests, twelve gates, pre-commit hook; `max-lines` 200 | `bun test`, `package.json`, `eslint.config` | every slice below names its first failing test and its files stay under 200 |

---

## 2. Reconciliation with `01-agents.md`, section by section

**Keep** means built or still right; **replace** means this plan's section is the new
text; **kill** means dropped with the reason. Nothing diverges silently.

| 01 § | Subject | Verdict | Reason |
|---|---|---|---|
| 0 | "invoked from exactly two doors, never drives the pipeline" | **replace** (§4) | still true *inside a run*. A director above the *film* is now wanted and is safe when it lives between runs and writes only hashed inputs. Two kinds, two rule sets |
| 1 | evidence table | **keep** | every row still holds; §1 adds the new ones |
| 2.1 | (a) agent-is-a-stage rejected; (b) above-the-pipeline rejected; (c) inside `run()` chosen | **keep (a); replace (b); keep (c) for stage agents** | (b) was rejected for "memory between steps" and "a 7B in the critical path of every run". The director here has no state the edit DAG and manifest do not hold, and it is not in the render path: it runs when nothing else does |
| 2.2 | stateless by construction | **keep**, one amendment | a director's "memory" is the `messages`, `edit_nodes` and `tool_calls` rows — persisted, visible, replayable. No in-process state, no `memory` tool (declined again) |
| 2.3 | `AgentKinds` augmentation, `AgentIn/Out`, per-agent `variables()`/`check()`, closed `ToolName` enum | **kill** | each agent needed a `src/agents/<kind>/{schema,agent,eval}.ts` — code per agent, which is the opposite of "add a folder". Stage agents already have typed IO: the **stage's** (`src/stages/<kind>/schema.ts`). Director agents' output is one shape: a `Decision` over their granted tools (§7.2). `check()` moves into the tools themselves (`checkOp`, `parseTimeline`); `ToolName` becomes a generated barrel. **Keep** `Ask`/`Refuse`, `AgentBudget`, `VariableSpec` (built) |
| 2.4 | registry: generated, not discovered | **split** (§5.3) | tools (code) → generated barrel, ADR 0003 applies. Packs (data) → discovered under `agents/`, like `profiles/`, gated by `agents:check`. `loadPack("agents", id)` already does this |
| 3.1 | what is live for us | **keep**, one amendment | a `SKILL.md` a host reads **is live now**, because the host reads it (§5.1). `triggers:` still declined: `routeIntent` decides |
| 3.2 | layout with `clarifier/` | **replace** | round three made the clarifier redundant: `ask` is one of the editor's three outputs and scored 2/20 where it should. A pack whose only output is a question is a seam with one consumer. Packs: `narrator`, `shot-designer` (stage); `editor`, `reviewer`, `director` (director). `direction/` stays plan 03's |
| 3.3 | the prompt manager | **keep** (built) | `src/core/prompt.ts` as is. One parser addition: an optional `# Host` section (§5.1) |
| 3.4 | recording and diffing | **keep** (built); tables replaced | see 6.2 |
| 3.5 | rules generated from the code that enforces them | **keep** (not built) | `REFUSALS` table in `edit-check.ts`, `gen:rules`, `rules/edit-ops.md`. Slice S3 |
| 3.6 | `agents:check` | **keep**, extend | plus: a granted tool must exist in the barrel; `# Host` only on a director pack; a local-offered tool must be flat; a stale eval fails |
| 4 | every agent ships its own eval | **keep**, extend (§10) | trajectory cases for directors; the corpus from eval3 becomes `agents/editor/eval/cases.yaml` |
| 5 | the tool table | **replace** (§6) | `model` is not a tool (it is the loop's own call); `agent.spawn` killed (one consumer; the host spawns its own; ADR 0011); `edit.stage` → `propose_edit`; `run.request` → `render`/`redo_stage`/`generate` with approval; `timeline.read` → `read_timeline`; `frames.read` → `read_frames`; `edit.check` folded into `propose_edit`; `artifact.read` → `read_trace` |
| 6.1 | the retry loop | **replace** (§7) | the shape (compose → call → parse → check → retry with reasons → exhausted) is kept for the local caller; what is new is the phase machine, the progress measure and who holds it |
| 6.2 | `agent_calls` + `agent_steps` | **replace** (§7.4) | `director_turns` (one row per model attempt, with prompt and response) and `tool_calls` (one row per tool invocation by any caller). Same questions answered, and the host's invocations are recorded too, which 01 could not do |
| 7 | caching: `packHash` → `identity()` → `paramsHash` | **keep** (built) for stage agents; **add** the director rule | a director's pack hash does **not** reach `artifactId` (§8.1) |
| 8 | the Governor under an agent caller | **keep**, add §8.3 | evict the director's model before spawning a render; the host has no local footprint at all |
| 9 | determinism and the hybrid | **keep** | `routeIntent` first, always |
| 10 | reliability | **keep**, extend (§9) | |
| 11 | slices A0–A6 | A0, A1 **done**; A2–A6 **replace** (§12) | |
| 12 | ADR 0016 draft | **replace** (§11) | the drafted text says "never drive the pipeline"; the new text says what *is* allowed above it |
| 13 | risks | **keep** the still-live rows; **add** (§13) | |

---

## 3. Who directs: settled, with what would change it

### 3.1 The three options, honestly

| | A. Host agent (Claude Code) | B. Local 7B | C. Tools first |
|---|---|---|---|
| quality today | frontier; the reference products' quality, by borrowing their host | 85 % usable on a **bounded op vocabulary** with the round-three harness; open-ended direction **never measured** | — |
| cost | the host's API, paid by whoever runs Claude Code; zero to the pipeline | zero | zero |
| memory on this machine | **none** | 4.8 GB, cannot sit beside FLUX (11.3 > 11) | — |
| works with nothing attached | no | yes | — |
| who holds the loop | the host | our code | — |
| what it needs from us | a sharp tool surface and a markdown contract | the same surface, a flat schema, a loop with a budget | the surface |

A and B are not exclusive. Both need the identical tools, the identical validation, the
identical trace. The only things that differ are listed in §3.3 and they are small.

### 3.2 The decision

**C, serving A and B as two callers of one surface, with B as the shipped default and A
as the day-one way to get frontier judgement.** The order is: surface (S0–S1), then the
host (S2) because it is cheap and because it runs the first real experiment — *is the
surface right?* — with the strongest model available, then the local loop (S3) measured
against the same corpus. That is the round-one lesson applied in advance: a bad number
from a 7B is uninterpretable until a frontier model has been shown to do well through
the same tools. If Claude Code scores poorly through `avs tool …`, the tools are wrong,
not the model.

**What this does to the premise.** "Fully local, zero API cost" is the product's first
sentence. Option A puts a frontier model in the loop. The honest statement, written into
ADR 0021: **the render path is zero-cost and local, without exception; the director is
pluggable; the director that ships is local; a host director costs whatever the host
costs the person who attached it, and the product never requires one.** The chat box
alone cannot reach option A, and this plan does not pretend otherwise: the box drives
the local director; Claude Code drives the host director; both drive the same `avs`.

**What would change it.**
- If the local 7B clears 0.8 usable on the *open-ended direction* corpus (§10.3), B is
  sufficient and A is a convenience. The plan already ships B as default, so nothing is
  rebuilt.
- If the host scores under ~0.8 on the edit corpus through the tools, the surface is
  wrong; fix tools before touching either director.
- If a local model that fits with headroom scores markedly better than 7B — 14B measured
  9.48 GB and was reverted for headroom (`providers/script/ollama-qwen.ts` header) — the
  profile's `director.model` line changes. Nothing else.
- If the person chooses to pay for an API director as a non-default profile, that is a
  `quality-paid.yaml` line (already blessed by `00-overview` and the memory note); making
  it the default needs a further ADR.

### 3.3 What differs between the two callers, exactly

| | Host (Claude Code) | Local (qwen2.5:7b-instruct) |
|---|---|---|
| **context** | ~200 k tokens; sees the whole timeline JSON, the check, the trace | nominal 32 k, runtime `num_ctx` unmeasured (§13.1); is given a **catalogue** (one line per shot: number, seconds, floor, first words) and the check's counts, never the Timeline JSON |
| **tools offered per turn** | all granted (≤ 10), with full JSON schemas from `z.toJSONSchema()` | a closed **enum** of ≤ 5 tool names chosen by the *phase* (§7.1), with flat scalar/enum arguments |
| **schema shape** | nested, typed, `anyOf` allowed | flat; `enum` and `maxItems` only; no `anyOf` (`JsonSchema`) |
| **who holds the loop** | the host; our verbs are stateless and return | `src/core/agent-run.ts`; the model is called at decision points |
| **termination** | the host's, bounded by ours: one render at a time, approval for anything that costs minutes | budget (`calls`, `seconds`), progress measure, `done` only when legal (§7.3) |
| **how it reads the pack** | `# System` + references + `# Host` as prose, via `avs skill <id>` and `.claude/skills/avs-<id>/SKILL.md` | `# System` + references + generated rules as the system instruction via `compose()`; never `# Host` |
| **trace** | `tool_calls` rows (caller `host:claude-code`) | `director_turns` + `tool_calls` (caller `local:qwen2.5:7b-instruct`) |
| **memory footprint** | none | 4.8 GB, evicted before any render spawns |
| **evidence on an edit node** | `host:claude-code@<packHash>` | `local:<model>@<packHash>` |

---

## 4. The Agent: two kinds, one type

### 4.1 The shape (`src/core/agent.ts`, imports only core)

The repo's convention is object literals through `defineX()` and a `deps` object, not
class hierarchies (`07-conventions.md`); `Governor` is a class because it owns a mutex.
An agent owns nothing mutable, so it is a typed value with a loader.

```ts
import { z } from "zod";
import type { AgentPack } from "@core/agent-pack.ts";
import type { Tool } from "@core/tool.ts";

/** Every director output can be a question or an honest refusal. */
export const Ask    = z.strictObject({ kind: z.literal("ask"),    question: z.string().min(1) });
export const Refuse = z.strictObject({ kind: z.literal("refuse"), reason: z.string().min(1) });

export const AgentBudget = z.strictObject({
  /** Model decisions per instruction. Round three averaged 2.3 s each. */
  calls: z.number().int().positive().max(8).default(4),
  seconds: z.number().positive().max(120).default(30),
  /** Renders this agent may REQUEST per instruction; a person still approves each. */
  renders: z.number().int().min(0).max(2).default(1),
});

/** New front-matter fields on AgentPackFront (agent-pack.ts), all optional for stage packs. */
export const AgentRole = z.enum(["stage", "director"]);
// tools:   z.array(z.string()).default([])     — names in the generated tool barrel
// budget:  AgentBudget.default({})
// role:    AgentRole.default("stage")
// eval:    z.strictObject({ threshold: z.record(z.string(), z.number()) }).optional()

export interface Agent {
  readonly pack: AgentPack;                 // id, role, model, template, snippets, hash
  readonly role: z.infer<typeof AgentRole>;
  /** Resolved against the barrel at load; an unknown name is a load error, not a runtime surprise. */
  readonly tools: ReadonlyArray<Tool>;
  readonly budget: z.infer<typeof AgentBudget>;
}

/** The only constructor. `tools` is the barrel, handed in: core imports no registry. */
export function loadAgent(root: string, id: string, tools: ReadonlyArray<Tool>): Agent;
```

What an agent does **not** own: code. No `variables()`, no `check()`, no per-agent
schema file. A stage agent's IO is its stage's; a director agent's output is a
`Decision` over its tools (§7.2); validation lives in the tools. That is what makes a new
agent a folder.

### 4.2 Two kinds, two rule sets

| | **Stage agent** | **Director agent** |
|---|---|---|
| examples | `narrator`, `shot-designer`, `direction` (plan 03), `frame-reviewer` (plan 03) | `editor`, `reviewer`, `director` |
| where it runs | inside a provider's `run()`, per unit, inside that provider's Governor lease | **between** runs: in the server (chat door) or `avs direct` (CLI); never inside `runPipeline()` |
| input | the unit's typed input, as today | an `Observation`: catalogue, check counts, last findings, the instruction, the last question and answer |
| output | the stage's `StageOut`, an artifact | a `Decision`: one tool call, or `ask`, or `done` — never an artifact |
| tools | none by default; may be granted read-only tools (`read_trace`) later, when a second stage agent needs one | the granted subset of §6; mutating tools only with approval |
| pack hash reaches `artifactId` | **yes**, via `identity()` (built) | **no**, by decision (§8.1) |
| recorded as | `llm_calls` (built) | `director_turns` + `tool_calls` |
| may decide unit boundaries | **never** (the beats scar) | n/a — it never plans units |
| may run while a render is going | it *is* the render | **never**: `live.list()` busy → refused, as for `generate` |
| data flows to the next agent through | the manifest (an artifact row) | an edit node, a run request, a `--set` — all persisted, all hashed |

"Data flowing agent to agent" is therefore always a typed, persisted value: narrator →
shot-designer through the script artifact; director → every stage through a run request
or an edit node; reviewer → editor through the film check's findings. Never a shared
context, never an object in memory.

### 4.3 Why "inside a provider's `run()`" still holds for stage agents

Unchanged from 01 §2.1: `plan()` must be deterministic; a model must not choose unit
boundaries; the lease is the provider's. Nothing above moves a stage agent.

### 4.4 Why "never above the pipeline" is relaxed, and exactly how far

01 rejected an orchestrator above the pipeline for two reasons: it would need state the
manifest does not hold, and it would put a 7B in the critical path of every run. Both are
answered by the *between-runs* rule:

- The director's effects are inputs the pipeline already hashes: `edits` (compose's unit
  input), `paramsHash` (`--set`), `topic`/`sources` (script's unit input). It has no
  other write. Its state is the edit DAG and the `tool_calls` rows.
- It is not in the render path. `avs run` with no director produces the same film it
  does today. A director that is slow or wrong costs a staged card a person reads, never
  a frame.
- It never runs inside `runPipeline()`, so `src/pipeline/` does not learn the word.

What stays forbidden: a model deciding at run time which stage runs next, a model writing
an artifact, a model writing the Timeline or composition HTML. ADR 0013's "no runtime
tool selection inside the DAG" survives intact; what is new is tool selection *around* it.

---

## 5. Openness, made concrete

The user's word, taken literally: new agents and new tools are addable without editing
core, the way both reference products add a skill by adding a folder.

### 5.1 A new agent is a folder

```
agents/<id>/
  AGENT.md               front matter + "# System" + "# User" [+ "# Host" on a director]
  references/*.md        long prose, concatenated into # System (built)
  rules/*.md             GENERATED from the code that enforces them (gen:rules, S3)
  eval/cases.yaml        the corpus; a pack without one fails agents:check (S5)
  eval/results/latest.json   produced by `bun run eval <id>`; stale packHash fails the build
```

`bun run gen:agent --id <id> --role director|stage [--tools a,b]` emits the folder with a
skeleton `AGENT.md`, an empty corpus and the `references/` directory. **It emits nothing
under `src/`.** What a person then does not edit: `src/core/*`, `src/api/*`, `src/cli/*`,
any registry. How it becomes reachable:

- a **director** pack is reachable at once: `avs direct <id> "<instruction>"` (local
  caller), `avs skill <id>` (host caller), and the chat once a profile names it
  (`profiles/<id>.yaml: director: <pack id>` — a data seam, like `route:`). Which pack
  the chat's local loop uses is a profile line; that is option C's "the caller becomes a
  config line", literally.
- a **stage** pack is reachable when a provider `loadPack()`s it, which is a provider
  change through `gen:provider`, exactly as today.

The one parser addition: an optional **`# Host`** section. It is the English work loop a
host agent follows — HyperFrames' "Work loop" — naming the `avs tool …` verbs in order.
The local loop never sends it (code holds that loop). `agents:check` rejects `# Host` on
a stage pack. `section()` in `agent-pack.ts` already splits on `^# \w+$`, so this is a
field on `AgentPack` and one gate rule, not a new parser.

`bun run gen:skills [--check]` writes `.claude/skills/avs-<id>/SKILL.md` for every
director pack with a `# Host` section: front matter (`name`, `description` from the
pack), then "Run `avs skill <id>` and follow it". A pointer, generated, with `--check` in
`bun run check` so it cannot go stale. (Claude Code reads project skills from
`.claude/skills/<name>/SKILL.md`; confirm the path against the installed version when S2
lands — it is the one host convention this plan relies on and did not verify in code.)
No `.claude/` directory exists in the repo today.

### 5.2 A new tool is one generated file

```
src/tools/<name>.ts            defineTool({ meta, input, output, run })  — from gen:tool
test/tools/<name>.test.ts      stub, as gen:provider emits
src/generated/tools.ts         the barrel, regenerated by gen:registry — never hand-edited
docs/12-tools.md               the inventory, between markers, from gen:docs
```

`bun run gen:tool --name <snake_name> [--mutates] [--approval] [--local]` emits the first
two and regenerates the second two. What a person does not edit: `src/core/*`, the
generic `avs tool` adapter, the chat, the loop. A pack grants the tool by listing its
name; `agents:check` fails on a name the barrel does not have.

```ts
// src/core/tool.ts — the contract. Imports only core.
export const ToolMeta = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]*$/u),
  description: z.string().min(1),
  /** Writes anything — a row, a file, a process. Read-only tools need no approval and no busy check. */
  mutates: z.boolean(),
  /** Order of magnitude a person waits: ms, seconds, or minutes (a render). */
  costs: z.enum(["ms", "seconds", "minutes"]),
  /** A person must have said yes before this runs. Implied by costs: "minutes". */
  approval: z.boolean(),
  /** Offerable to the local caller: its input must be flat (scalars, enums, one short array). A test asserts it. */
  local: z.boolean(),
  version: z.string(),
});

export interface ToolContext {
  readonly db: Db;
  /** Whether a render is going. The server answers from live.list(); the CLI from ps. */
  busy(): boolean;
  /** Register a spawned run so the chat can show it. The CLI's is a no-op. */
  onSpawn(runId: string, stages: ReadonlyArray<string>): void;
  /** Who is calling, for the trace row. */
  readonly caller: string;                   // "host:claude-code" | "local:qwen2.5:7b-instruct" | "person:cli"
  readonly threadId?: string;
  /** Evict this model before spawning anything heavy. Set by the local loop; absent for the host. */
  readonly residentModel?: string;
  readonly approved: boolean;
}

export interface Tool<I = unknown, O = unknown> {
  readonly meta: z.infer<typeof ToolMeta>;
  readonly input: z.ZodType<I>;
  readonly output: z.ZodType<O>;
  run(input: I, ctx: ToolContext): Promise<ToolResult<O>>;
}
export type ToolResult<O> =
  | { ok: true; out: O }
  | { ok: false; code: "needs-approval" | "busy" | "refused" | "no-such-run" | "invalid"; message: string; detail?: unknown };

export function defineTool<I, O>(t: Tool<I, O>): Tool<I, O>;
```

`ToolContext` is the deps object `07-conventions.md` prescribes: the server wires `live`,
the CLI wires `ps`; a tool imports neither.

### 5.3 Registry: tools generated, packs discovered — and why that is not a contradiction

ADR 0003's argument is about **code**: a runtime glob of TypeScript cannot survive `bun
build --compile`, and registration in behaviour hides from review. So `src/tools/` gets
a generated barrel, a `tools-sync` test (a file without an entry fails), and a `gen:docs`
inventory — the provider pattern, verbatim.

Packs are **data**, like `profiles/*.yaml` and `formats/*.yaml`, which are read from disk
at run time and have never needed a barrel. `loadPack("agents", id)` already reads them.
The property ADR 0003 wanted — registration visible in review, a forgotten half failing
CI — is supplied by `agents:check`, which walks `agents/` at build time. Discovery for
data, generation for code: the split OpenMotion uses (`loadLibrarySkills` at run time;
`tool-dispatcher.ts` in code) and HyperFrames uses (`skills/` folders; `commands/*.ts`).

### 5.4 Boundaries (`.dependency-cruiser.cjs`)

`src/tools/` may import `src/core/`, `src/shared/`, `src/pipeline/topo.ts` only. It may
not import `src/api/`, `src/stages/`, `src/providers/`, or a sibling tool (resolve a
sibling through the registry, as providers do — rule `no-sibling-tools`). Nothing in
`src/core/`, `src/shared/`, `src/pipeline/`, `src/stages/`, `src/providers/` imports
`src/tools/` (rule `tools-are-leaf-ward-of-api`). `src/api/` and `src/cli/` import tools
and wire the `ToolContext`.

Why tools cannot import `src/api/`: `submitEdit` imports `@core/registry.ts`, and a
generated barrel of tools read by core would close a runtime cycle (`core/tool-registry →
generated/tools → tools/render → api/submit-edit → core/registry → generated/registry`).
So the mutating bodies move *into* the tools — `render` **is** `submitEdit`'s body;
`generate` **is** `spawnRun`'s — and `src/api/` calls them. That is a move, not a rewrite,
and the chat's `staged`/`render`/`generate` cases shrink to one line each.

The reader of the tool barrel is `src/core/tool-registry.ts` (`toolByName()`,
`allTools()`); the cruiser rule `only-registry-reads-generated` widens to name it. The
loop (`agent-run.ts`) takes `tools` as a parameter and reads no registry.

### 5.5 What we copy from each product, and what we do not

| From | Copied | Declined |
|---|---|---|
| HyperFrames | a markdown contract with numbered rules and a Work loop (`# Host`); `check --json` as the loop's measure; curating ~10 verbs for the agent out of a larger CLI; "render when the person approves" | `memory add` (a preference that changes behaviour without changing a hash); the agent writing the composition HTML (plan 04 §7 and `10-editing.md` already say why) |
| OpenMotion | a skill catalogue discovered at run time; tools as a typed registry with `validateInput`; `list_skills`/`get_skill` as `avs skills`/`avs skill <id>`; `list_tools` as `avs tools --json` | an MCP server **now** — one host exists (Claude Code via Bash). When a second host exists the `avs tool` adapter becomes an MCP `tools/call` in one file; ADR 0011 |

---

## 6. The tool surface

Ten tools. Each exists as a function or a command today; the adapter column says what
moves. Input and output are zod in the tool file; the shapes below are their meaning.

| Tool | Input | Output | Mutates | Costs | Approval | Local | Exists today as | Adapter |
|---|---|---|---|---|---|---|---|---|
| `read_timeline` | `{ run?: string }` (default `latestRun`) | `{ runId, timeline: Timeline, shots: ShotFacts[], catalogue: string }` | no | ms | no | yes (returns the catalogue line only to the local caller) | `timelineOf()` ×2 (`api/chat.ts`, `cli/check-film-command.ts`), `shotFacts()` | one implementation; both callers delete theirs |
| `check_film` | `{ run?: string }` | `{ runId, findings: FilmFinding[], counts: {P0,P1,P2,info} }` | no | ms | no | yes | `checkTimeline()`, `avs check-film`, `GET /runs/:id/film-check` | command and route call the tool |
| `read_frames` | `{ run: string }` | `{ frames: { unitId, path }[] }` — paths, never pixels | no | ms | no | no | `GET /api/runs/:id/frames` | route calls the tool |
| `read_trace` | `{ run: string, llm?: boolean }` | `{ stages: StageRun[], llm?: { purpose, instructionHash, promptHash, durationMs }[] }` | no | ms | no | no | `avs trace`, `stageRunsFor`, `llmCallsFor` | command calls the tool |
| `run_status` | `{ run: string }` | `RunView` | no | ms | no | yes | `live.get()`, `GET /api/runs/:id`; CLI reads `runs/<id>/run.log` through `applyLog` | the `ToolContext` decides which |
| `propose_edit` | `{ run, head?, ops: EditOp[1..3], instruction, evidence }` | `{ nodes: {id, op}[], head, described: string[] }` or `{ ok: false, code: "refused", detail: OpRefusal[] }` | **yes** (append-only rows) | ms | no — staging is free, as today | yes (flat: `op` enum, `shot` integer, `seconds`, `preset` enum, `gainDb`) | `checkOp` + `putEditNode` (the `staged` case in `chat.ts`) | the chat case calls the tool |
| `render` | `{ run, head, approved }` | `{ runId }` (202) | **yes** | minutes | **yes** | yes | `submitEdit` + `argvForRedo` | body moves into the tool; `submitEdit` becomes a call |
| `redo_stage` | `{ run, stage, set?: string[], approved }` | `{ runId }` | **yes** | minutes (one image ≈ 1 min) | **yes** | no (free-form `--set` is not flat) | `redoCommand`, `applyOverrides` | the CLI spawns through the tool |
| `generate` | `{ topic, minutes?, images?, animated?, sources?, approved }` | `{ runId }` | **yes** | minutes | **yes** | yes | `spawnRun` (the `generate` case in `chat.ts`) | body moves into the tool |
| `ask` | `{ question }` | terminal | no | ms | no | yes | — | a result kind, not an action: ends the local turn with a `ChatMessage { kind: "ask" }`; the host simply replies |

Every mutating tool refuses with `busy` while `ctx.busy()`. Every `approval` tool refuses
with `needs-approval` unless `ctx.approved`; the chat sets it only on the `render` intent
("render it"), the CLI only on `--approve`, the local loop never. `render` and `redo_stage`
and `generate` call `evict(ctx.residentModel)` before spawning when it is set (§8.3).

**The CLI adapter is one file, not ten.** `avs tool <name> [--json '<args>'] [--approve]`
parses args against `tool.input`, runs it with a CLI `ToolContext`, prints `ToolResult` as
JSON; `avs tools [--json]` prints every tool's `meta` and `z.toJSONSchema(input)`. The
existing hand-written verbs (`check-film`, `trace`, `redo`) keep their flags and call the
same tools, so a person's muscle memory and a host's schema are the same code.

**Deliberately not tools, and why** (01 §5's list, extended):

| Not a tool | Why |
|---|---|
| write an artifact | only a provider persists; a director reaches the film through inputs |
| run a stage inline | ADR 0013; batch-by-model (ADR 0004) |
| write the Timeline or composition HTML | `10-editing.md`: an op is a validated value, never a mutation; plan 04 §7 |
| shell, network, arbitrary files | a render must be a pure function of hashable inputs; code written at run time is not one |
| memory | a preference that changes behaviour without changing a hash is the stale-artifact bug in another coat |
| edit a profile, style or pack on disk | behaviour that changes without a diff and a hash; a person edits those |
| change the narration text | `BeatsOut` is read by four `plan()`s; change `sources.md` and re-run (`ARCHITECTURE.md` "Not built yet") |
| delete anything | every table is append-only; undo moves the head |
| `agent.spawn` | one consumer; the host spawns its own; ADR 0011 |
| `wait_for_run` | the CLI's `--wait` tails `run.log` to `run:end`; the server has SSE. A tool that blocks for minutes is a verb a loop will hang on |

---

## 7. The orchestration loop

### 7.1 Who holds it

**Host caller:** the host. Our verbs are stateless, return at once, and refuse what they
must (`busy`, `needs-approval`). The `# Host` section tells the host the order:
`read_timeline` → `check_film` → decide → `propose_edit` → show the person the staged
card → only on their yes, `render` → `run_status`/`check_film` on the new run → compare →
stop. The host cannot loop the pipeline: one render at a time, and each costs an
approval.

**Local caller:** `src/core/agent-run.ts`, a phase machine that code holds:

```
direct(agent, observation, tools, ctx, record):
  phase = "decide"; applied = 0; renders = 0; measure = counts(observation.check)
  for attempt in 1..budget.calls while elapsed < budget.seconds:
    offered  = offer(agent.tools, phase, renders)            # the enum for THIS phase, ≤ 5 names
    prompt   = compose(pack.template, { run: runVars, turn: observe(observation, offered) })
    raw      = chat({ system: prompt.system, prompt: prompt.user, schema: decisionSchema(offered), seed })
    decision = Decision.safeParse(tryJson(raw))              # director_turns row either way
    if !decision.ok:                  prompt = composeRetry(prompt, raw, [parse error]); continue
    if decision.kind == "ask":        return ask                               # honest stop
    if decision.kind == "done":       if legalDone(applied, measure) return done
                                      else prompt = composeRetry(prompt, raw, ["done is not allowed before acting"]); continue
    result = tools[decision.tool].run(decision.args, ctx)                     # tool_calls row
    if !result.ok:                    prompt = composeRetry(prompt, raw, [result.message]); continue
    applied++; observation = refresh(observation, result)
    if decision.tool is mutating-and-costs-minutes: renders++; return proposed  # a person decides; the loop never waits on a render
    phase = next(phase, result)
  return { kind: "refuse", reason: "no valid decision in N attempts: " + last issues, status: "exhausted" }
```

Phases and what each offers (the enum is the phase's, so a 7B never sees ten tools):

| phase | offered | leaves when |
|---|---|---|
| `decide` | `propose_edit`, `ask`, `done` (only if `legalDone`) | an edit is proposed → `proposed`; a question → return |
| `proposed` | — | the loop **returns** with the staged card; the person's "render it" is the existing `render` intent, outside the loop |
| `review` (reviewer pack, after a render) | `propose_edit` with `fix` ops from `check_film`, `done` | counts did not fall, or no mechanical fix → return |

The loop never calls a tool that costs minutes. It stages; a person renders. `avs review
--apply` (plan 03 §5.1) is the one exception and it is a person at a CLI with the flag.

### 7.2 The Decision schema, flat by construction

```ts
// src/core/decision.ts
export const Decision = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("act"), tool: z.string(), args: z.record(z.string(), z.unknown()), reason: z.string().min(1) }),
  z.strictObject({ kind: z.literal("ask"),  question: z.string().min(1), reason: z.string().min(1) }),
  z.strictObject({ kind: z.literal("done"), summary: z.string().min(1), reason: z.string().min(1) }),
]);
/** The JSON schema sent to Ollama for ONE phase: `kind` enum, `tool` enum of the offered names,
 *  the union of their flat args as optional fields, `ops` with maxItems 3. Derived, tested against
 *  every `local: true` tool's input: a tool whose input cannot be expressed here fails the test. */
export function decisionSchema(offered: ReadonlyArray<Tool>): JsonSchema;
```

`JsonSchema` gains `maxItems` on arrays (one line in `shared/ollama.ts`, one test).
`required: ["kind", "reason"]`; the field descriptions say "doing nothing is not a legal
answer: act, ask, or — only after acting — done". The four worked examples from round
three move into `agents/editor/references/examples.md`, verbatim.

### 7.3 Termination, concretely

Round two failed by paralysis because `{"ops": []}` satisfied the schema. Here:

1. **No empty branch exists.** `act` requires a tool and args; `propose_edit`'s `ops` has
   `minItems: 1`; `ask` requires a question; `done` requires a summary. An empty answer is
   a parse failure, retried once with the reason quoted, then `exhausted`.
2. **`done` is legal only when it is true:** after at least one applied action in this
   instruction, or when `check_film` reports no P0 and no P1. `legalDone()` is code.
3. **A progress measure, not a feeling.** For the reviewer, the tuple `(P0, P1, P2)` must
   fall lexicographically between passes or the loop stops with "counts did not fall"
   (plan 03 §5.1's rule, now the stop condition of a director rather than a CLI).
4. **A hard budget:** `calls` (default 4), `seconds` (30), `renders` (1, and even that is
   only a *request*). Exhaustion is a `refuse` with `status: "exhausted"` and the model's
   last answer attached — shown to the person, never swallowed.
5. **Busy is a wall:** no turn starts while a render is going.
6. **The person is the outer loop.** Every mutating step that costs minutes returns to
   them. The system cannot spend GPU without a yes.

### 7.4 What a turn costs

| | local | host |
|---|---|---|
| model load | 3–5 s when evicted (unmeasured; Ollama's load of a 4.7 GB q4 on this machine — measure in S3) | none |
| one decision | 2.3 s avg, round three | the host's latency |
| tools | ms (`read_timeline`, `check_film`, `propose_edit`) | same |
| a render | minutes, and outside the loop | same |
| worst case per instruction | 4 × ~3 s + load ≈ 20 s before an honest refusal | bounded by the host |

### 7.5 The trace rows (`src/core/db/agents-schema.ts`, ADR 0010: columns, not logs)

```ts
export const toolCalls = sqliteTable("tool_calls", {
  id: text("id").primaryKey(),                  // hashJson({ threadId|runId, seq, tool, input, caller })
  threadId: text("thread_id"), runId: text("run_id"),
  seq: integer("seq").notNull(),                // recorded order, never the clock (the stage_runs scar)
  caller: text("caller").notNull(),             // host:claude-code | local:<model> | person:cli
  agentId: text("agent_id"), packHash: text("pack_hash"),
  tool: text("tool").notNull(), toolVersion: text("tool_version").notNull(),
  input: text("input").notNull(), output: text("output"),
  status: text("status").notNull(),             // ok | needs-approval | busy | refused | invalid | error
  editNodeId: text("edit_node_id"), spawnedRunId: text("spawned_run_id"),
  durationMs: integer("duration_ms").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("tool_calls_thread").on(t.threadId, t.seq), index("tool_calls_run").on(t.runId, t.seq)]);

export const directorTurns = sqliteTable("director_turns", {
  id: text("id").primaryKey(),
  threadId: text("thread_id"), runId: text("run_id"),
  seq: integer("seq").notNull(), attempt: integer("attempt").notNull(),
  agentId: text("agent_id").notNull(), packHash: text("pack_hash").notNull(),
  model: text("model").notNull(), phase: text("phase").notNull(),
  system: text("system").notNull(), prompt: text("prompt").notNull(), response: text("response").notNull(),
  instructionHash: text("instruction_hash").notNull(), promptHash: text("prompt_hash").notNull(),
  decision: text("decision"),                   // the parsed Decision, or null when it did not parse
  status: text("status").notNull(),             // ok | ask | done | refuse | exhausted | parse-error | error
  toolCallId: text("tool_call_id"),
  durationMs: integer("duration_ms").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("director_turns_thread").on(t.threadId, t.seq, t.attempt)]);
```

Why not `llm_calls`: its `run_id` is NOT NULL and a director turn precedes any run. Why
not loosen it: SQLite cannot drop NOT NULL in place, and the populated-database migration
scar (`experiments.md`, 2026-12-06) says a rebuild is the riskiest migration there is. A
director turn is a different fact anyway: it has a phase and a decision.

"Which agent did what, in order, with its prompt and answer" is `director_turns ⋈
tool_calls` by `(threadId, seq)`. For the host, `tool_calls` alone is the trace — its
reasoning is its own, but every effect it had is a row. Reached from `avs trace --tools
[--thread|--run]`, `GET /api/threads/:id/tools`, and a chat card ("show the reasoning")
on every `ask`, `refuse` and staged message that carries a `turnId`. Nothing in
`src/pipeline/` reads either table; pruning them cannot affect resume.

---

## 8. Caching and the Governor under an agent caller

### 8.1 Precisely what is hashed

| Thing | Hashed into | Mechanism | Status |
|---|---|---|---|
| a stage agent's pack (`AGENT.md` + references + rules) | `paramsHash` → `artifactId` | `identity()` (built) | built |
| a director's edit | compose's `inputHash` | `edits` in `compose.plan()`'s unit input (built) | built |
| a director's `--set` | `paramsHash` of that provider | `applyOverrides` (built) | built |
| a director's `generate` | script's `inputHash` | `topic`, `sources`, `targetMinutes` in the unit input (built) | built |
| a director's **pack** | **nothing in `artifactId`** | by decision | — |
| a director's decision | `edit_nodes.evidence`, `director_turns.packHash`, `tool_calls.packHash` | the new rows | S1, S3 |

The director's pack hash stays out of `artifactId` on purpose: the manifest caches
*films*, not *conversations*. Two directors — or one person and one model — reaching the
same edit from the same run must be one compose `inputHash` and one cache hit. Who
reached it is answered by `evidence`, which is what the column was added for.

### 8.2 `render` twice with the same inputs

`render(run, head)` folds the path to `head` (`foldLog`, canonical), writes
`runs/<id>/edits.json`, spawns `avs redo compose --from-run <run> --edits <path>`.
`redoCommand` sets `force: ["compose"]`, so compose is **recomputed** — a pure function
over the same beats, assets and edits, in milliseconds — and writes the same Timeline
bytes (asset paths are relative to `artifactsDir`; nothing in the input is a clock).
`render.plan()` hashes that Timeline; `isFresh()` finds the earlier row with its file
present; `render` is **reused**. Second call: a new `runs` row, a new `run_artifacts`
set, one `stage_runs` row saying `render: reused 1`, zero GPU, under two seconds. The
first failing test of S1 asserts exactly that on the mock profile. (`put()` on an
identity that already exists is upsert-by-unique-index; confirm in the test rather than
by reading — the e2e test counts rows.)

### 8.3 The Governor

- **Stage agents:** unchanged; the provider's `ramGB`/`heavy` come from the pack's
  `model` and the pipeline leases as today.
- **Local director:** runs in the server or the CLI process, which has no Governor and
  sees a render only through `live.list()` (server) or `ps` (CLI). Rules: (1) no turn
  while busy; (2) the loop's `chat()` uses `keep_alive: "2m"` as every call does; (3)
  **every tool that spawns calls `evict(ctx.residentModel)` first** — qwen's 4.8 GB plus
  FLUX's 6.5 GB is 11.3 GB against an 11 GB budget, and the two-minute TTL would still be
  running when FLUX loads. A test: "`render` with `residentModel` set calls `evict` before
  `spawn`" (fake spawn, fake evict, order asserted).
- **Host director:** no local model; zero Governor interaction. On this machine that is
  the host's strongest practical argument, and the plan says so.
- `budgetGB` stays 11; a director pack whose `model.ramGB` exceeds it fails `agents:check`.

---

## 9. Reliability: never a silently wrong video

Before a render starts, in order, each a value with a stable code:

1. `EditOp.safeParse` (zod) — a malformed op is `invalid`, with the issue.
2. `checkOp` per op against `shotFacts` of the run — `no-such-shot`,
   `shorter-than-narration`, `would-empty-video`; a refused op refuses the **whole**
   `propose_edit` and quotes every refusal, so a retry sees them all.
3. `foldLog` — canonical; a state reached twice is one hash.
4. `render` requires `approved`; the chat sets it only on the `render` intent. A director
   never sets it.
5. `redoCommand` parses `Edits` before spawning — a bad file costs a message, not a run.
6. `compose` builds through `buildTimeline()` and the IR is validated strictly
   (`parseTimeline`): a field a renderer would not understand is an error.
7. `checkTimeline` runs in `compose.run()` and the findings are on the card before anyone
   waits for ffmpeg.
8. The renderer consumes only the Timeline. No model output touches it.

Plus: every director op carries `evidence: "<caller>@<packHash>"`, so a bad video names
its author; `ask` is always legal, so "I don't know" is a typed value; exhaustion is a
visible refusal with the last answer attached; the stage agents keep mechanical
grounding (`shared/grounding.ts`) that no pack can opt out of; a stale eval fails the
build (§10). The guarantee is not "the model is right"; it is "nothing the model says
reaches a frame without passing the same checks a typed sentence passes, and everything
it said is on a row".

---

## 10. Every agent ships an eval

### 10.1 Harness

`bun run eval <id> [--cases a,b] [--repeat 3] [--model id] [--caller local]`
(`scripts/eval.ts` + `src/core/agent-eval.ts`). It runs **through `direct()` and the
shipped pack** with a fake `ToolContext` whose `propose_edit` records instead of writing,
against fixture timelines under `fixtures/eval/`. It refuses while a render is going.
Output: one line per case in eval3's format (`ok | ~ | FAIL  2.1s  2 ops (2 valid)
ASK: "…"  <utterance>`), then `usable n/N`, `shaped n/N`, `asked n/N`, `p50/p95`,
`packHash`, `model`, and the refusal histogram with reasons — the omission that let
round one's headline survive. Writes `agents/<id>/eval/results/latest.json`
(`{ packHash, model, date, usable, shaped, asked, p50, p95, cases }`), the previous to
`history/<date>.json`, and prints a ready row for `docs/experiments.md`. `--repeat 3`
reports variance: a case passing 1/3 is not a pass.

### 10.2 Corpus

`agents/<id>/eval/cases.yaml`. For a director pack a case is a **trajectory**:

```yaml
threshold: { usable: 0.8 }          # round three measured 0.85; the gate sits just under
fixture: fixtures/eval/eleven-shots.json
cases:
  - id: punchier
    instruction: "make it punchier"
    expect: { kind: [act, ask], tool: propose_edit, ops: { min: 1, max: 3 }, ask: { namesShotOrOffersTwo: true } }
  - id: rain-breathe
    instruction: "let the rain shot breathe"
    expect: { kind: [act], tool: propose_edit, ops: { all: [{ op: retime, shot: 7 }] } }
  - id: slow-everything
    instruction: "slow everything down"
    expect: { kind: [act], ops: { every: { op: retime } } }
```

The twenty utterances and their predicates in `agent-ops-eval3.ts` are the editor's first
corpus, moved verbatim, plus the eight deliberately vague utterances from
`test/shared/intent.test.ts` (44 rows; the router refuses those eight, so they are
exactly what the editor receives). For a stage pack the corpus is plan 03 §7's table.

### 10.3 The unmeasured corpus, named

Open-ended direction — "make it feel more like a museum film", "the look is too warm",
"this needs a slower rhythm" — has **never** been measured on the 7B. `agents/reviewer/
eval/cases.yaml` gets twenty such lines whose predicates are over `check_film` deltas and
`direct`/`motion` ops (plan 03 D3's ops). Its threshold decides whether the reviewer is
routed in a profile. Until the number exists, the reviewer is reachable only from
`avs direct reviewer` and `avs review`, never from the chat.

### 10.4 The gate

`agents:check` fails when: a pack has no `eval/cases.yaml`; `latest.json.packHash !==
pack.hash` (an instruction that changed without a re-run); a pack granted a mutating
tool has `usable` under its threshold. CI has no Ollama, so `latest.json` is committed
with the pack change; `avs doctor` says when it is stale locally. The host caller is
**not** gated — its quality is recorded as an `experiments.md` row from running the same
corpus by hand (S2), because nothing in CI can call it.

---

## 11. The ADRs

The repo's ADR format is five lines (`docs/adr/0000-template.md`); both below follow it,
at 0014's density. The one permitted edit to `0013` is its `Status:` line.

### ADR 0016 — drop into `docs/adr/0016-agents-two-kinds-one-tool-surface.md`

```
# 0016 Agents: a stage kind inside providers, a director kind between runs, one typed tool surface — supersedes 0013
Status: accepted (supersedes 0013)
Decision: An agent is a markdown pack (agents/<id>/AGENT.md + references/ + generated rules/) composed by the prompt manager, hashed, recorded on every call and measured by a corpus beside it; it owns no code. Two kinds exist with different rules. A STAGE agent runs inside a provider's run(), per unit, under that provider's lease; its pack hash reaches artifactId through Provider.identity(). A DIRECTOR agent runs between runs, never inside runPipeline(), and acts only through typed tools (src/tools/, a generated barrel, exposed as functions, `avs tool <name>` and JSON schemas) whose every effect is an input the pipeline already hashes — an edit node, a `--set`, a run request; its pack hash does not reach artifactId. Anything that costs minutes needs a person's approval; nothing mutates while a render is going. Packs are discovered under agents/ and gated by agents:check; tools are generated and registered. The pipeline loop, the Governor and content-addressed resume are untouched.
Why: The product owner wants judgement — editing, review, direction — editable by a person, measurable, auditable, and extensible by adding a folder, with data flowing agent to agent. 0013 forbade a model above the DAG because it would need state the manifest lacks and would put a 7B in the critical path of every run; a director that writes only hashed inputs has no state the edit DAG and manifest do not hold, and is not in the render path at all. Both reference products (HyperFrames, OpenMotion; Apache-2.0) are a markdown contract, a sharp tool surface and a frontier host — neither calls a model to orchestrate — so the shape is known to work; what we add is a local caller measured by the same corpus (30 %, 15 %, 85 % on one instruction, docs/experiments.md) and a loop that cannot express doing nothing.
Consequence: src/core gains tool.ts, tool-registry.ts, agent.ts, decision.ts, agent-run.ts, agent-eval.ts and db/agents-schema.ts (tool_calls, director_turns); src/tools/ exists with its own boundary rules; gen:tool, gen:agent, gen:skills and eval exist; JsonSchema gains maxItems; agents:check gains tool, host-section and eval-staleness rules. A model never writes an artifact, a Timeline, a composition, a profile or a pack; never runs a stage; never decides unit boundaries; never spends GPU without a yes. src/pipeline/ does not know the word agent. 0013's "no framework" and "no runtime tool selection inside the DAG" stand.
```

### ADR 0021 — drop into `docs/adr/0021-director-is-pluggable-local-ships.md`

```
# 0021 The director is pluggable; the one that ships is local; the render path stays zero-cost
Status: accepted
Decision: One tool surface, two callers. The HOST caller is an agent the person attaches (Claude Code today), reading agents/<id>/AGENT.md's `# Host` section as a skill and holding its own loop over `avs tool …`. The LOCAL caller is qwen2.5:7b-instruct under a loop that code holds (src/core/agent-run.ts), offered a per-phase enum of the same tools with flat, enum-constrained schemas, bounded by a budget and a progress measure. Profiles name the local pack (`director:`); the chat drives only the local caller. The product requires no host.
Why: Measured: a local 7B is 85 % usable on a bounded op vocabulary with a good harness and 15–30 % without; open-ended direction is unmeasured. Both reference products get their quality from a frontier host over a sharp surface, which costs us nothing to allow and nothing in local memory — the host's strongest argument on a 16 GB machine where qwen cannot sit beside FLUX. Building the surface first means the caller is a config line and an eval, not a rewrite, and the first experiment — a frontier model through our tools — tells us whether the tools are right before any 7B number is read. "Fully local, zero API cost" is restated rather than quietly broken: it is a property of the render path and of the shipped default, not a ban on what a person attaches.
Consequence: The render path never calls an API; a paid or cloud director is a non-default profile and a further ADR if it is ever proposed as default. The host is not gated by CI; its quality is an experiments.md row. The local director is evicted before any render spawns. What would reverse this: the local 7B clearing 0.8 on the open-ended corpus makes the host a convenience; the host scoring under 0.8 on the edit corpus means the tools are wrong and are fixed first.
```

---

## 12. Slices, in order. Each ends green, commits alone, shows a person something.

Sizes are hours of focused work including the test, the gates and the docs line. Every
file stays under 200 lines; the split points are named where a file is likely to cross.

| # | Slice | First failing test | Visible | Hours |
|---|---|---|---|---|
| **S0** | **The tool module with no new behaviour.** `src/core/tool.ts` (contract), `src/core/tool-registry.ts`, `src/generated/tools.ts` from `gen:registry`, `scripts/gen-tool.ts`, `test/core/tools-sync.test.ts`; three read-only tools `read_timeline`, `check_film`, `run_status` wrapping existing functions; `avs check-film` and `GET /runs/:id/film-check` re-routed through `check_film`; the two `timelineOf()`s deleted; `avs tool <name> --json` and `avs tools --json` (one adapter, `src/cli/tool-command.ts`); cruiser rules `no-sibling-tools`, `tools-are-leaf-ward-of-api`, widened `only-registry-reads-generated`; `JsonSchema.maxItems`; names claimed in `SCHEMAS.md` | `test/cli/check-film-golden.test.ts`: **"`avs check-film --json` on the e2e run is byte-identical before and after routing through the tool"** (the golden is captured from the current command in the same commit); `test/core/tools-sync.test.ts`: "a file under src/tools/ with no barrel entry fails"; `test/cli/tool-command.test.ts`: "`avs tool check_film` prints a ToolResult whose findings equal `checkTimeline()`'s" | `avs tools` lists three tools with schemas; `avs tool check_film --json '{}'` prints the findings. Nothing else changes: `expected.json` untouched, test count up, all green | 4 |
| **S1** | **Mutating tools, the trace, approval.** `propose_edit` (the `staged` case moves in; `evidence` from `ctx.caller`), `render` (`submitEdit`'s body moves in), `redo_stage`, `generate` (`spawnRun`'s body moves in), `read_frames`, `read_trace`; `ToolContext` wired in `api/chat.ts` (live) and `cli/` (ps); `tool_calls` table + migration + the populated-db migration test extended; `evict` before spawn; `busy` and `needs-approval` codes | `test/tools/render-twice.test.ts` (mock profile): **"render twice at the same head: the second run's `stage_runs` has `render: reused 1, produced 0` and no new render artifact row"**; `test/tools/approval.test.ts`: "`render` without `approved` returns `needs-approval` and spawns nothing"; "`generate` while `busy()` returns `busy`"; `test/tools/evict-order.test.ts`: "with `residentModel` set, `evict` is called before `spawn`"; `test/core/migrations.test.ts`: "the `tool_calls` migration applies to a populated manifest" | the chat's staged card and "render it" work exactly as before (same `ChatMessage` kinds), and `avs trace --tools --run <id>` lists the two calls that made it | 6 |
| **S2** | **The host caller.** `# Host` section on `AgentPack` + the `agents:check` rule; `agents/director/AGENT.md` written as HyperFrames' is — a numbered contract, the tools by name, a Work loop ending in "stop at the staged card; render only on their yes"; `avs skill <id>` prints the host rendering; `avs skills`; `scripts/gen-skills.ts` → `.claude/skills/avs-director/SKILL.md` with `--check` in `bun run check`. **Then the experiment** (§13.2): the twenty-utterance corpus through Claude Code by hand, recorded in `experiments.md` | `test/core/agent-pack.test.ts`: **"a director pack with `# Host` exposes it as `pack.host` and composes a system half that does not contain it; a stage pack with `# Host` fails `agents:check` naming the rule"**; `test/scripts/gen-skills.test.ts`: "a stale SKILL.md fails `--check`" | open Claude Code in the repo, type "make the last film punchier", watch it call `avs tool read_timeline`, `check_film`, `propose_edit`, and stop at the card. The experiments row | 4 + the experiment |
| **S3** | **The local loop.** `src/core/agent.ts` (`loadAgent`), `decision.ts` (`Decision`, `decisionSchema`, the flatness test), `agent-run.ts` (`direct`, phases, `legalDone`, budget), `director_turns` + migration; `agents/editor/AGENT.md` with round three's instruction and `references/examples.md` verbatim, `rules/edit-ops.md` from `gen:rules` over a `REFUSALS` table in `edit-check.ts`; `scripts/eval.ts` + `src/core/agent-eval.ts`; `agents/editor/eval/cases.yaml` (the 20 + 8); chat door: `needs-model` → `direct(editor)` when not busy and the profile names it (`profiles/hybrid-fast.yaml: director: editor`); `ChatMessage` kinds `ask`, `refuse` with `turnId`; `avs direct <id> "<text>"` | `test/core/agent-run.test.ts` (fake model, fake tools): **"an answer with zero ops and no question is a parse failure, retried once with the reason quoted in the next user message, then returned as `refuse` with `status: exhausted` and the last answer — never an empty staged card"**; "`done` before any act is rejected and retried"; "a mutating tool that costs minutes ends the turn with `proposed`"; "the budget of 4 calls is never exceeded"; `test/core/decision.test.ts`: "every `local: true` tool's input is expressible in `decisionSchema`"; `test/api/chat-reply.test.ts`: "`make it punchier` with a run and not busy invokes the editor; while busy it is `refused`"; `test/scripts/gen-rules.test.ts`: "`rules/edit-ops.md` names every `REFUSALS` code" | "make it punchier" in the box stages ≤ 3 ops you read, or asks one question; `bun run eval editor` prints a number within ±2/20 of round three (if it does not, the pack is not the same prompt, and that is the finding) | 8 |
| **S4** | **The reviewer and the progress measure.** `agents/reviewer/AGENT.md` (director, tools: `check_film`, `read_timeline`, `propose_edit` with the fix table from plan 03 D3's `fixes.ts`); the `review` phase with "counts did not fall"; `avs review <run> [--passes 2] [--apply]` as `direct(reviewer)` over `render` (the one caller that sets `approved` from a flag); minimal `avs compare` (counts per rule, delta, ops between nodes) | `test/core/agent-run.test.ts`: **"with a crafted pair of findings whose fixes conflict, the loop stops after two passes with `counts did not fall`"**; `test/cli/review.test.ts` (mock): "a forced `last_line_short` yields one `retime`; after `--apply` the second run's P1 is lower and `compare` prints the delta" | `avs review run_x --apply` renders a second pass and prints `pass 2: 3 P1 → 1`; the chat card's "fix these" stages the same ops | 6 |
| **S5** | **Openness closed out, and the stage-agent evals.** `scripts/gen-agent.ts`; `agents/shot-designer/eval/` and `agents/narrator/eval/` (plan 03 D5's corpora); `agents:check`: no corpus, stale `latest.json`, threshold under a mutating grant, unknown tool name, `model.ramGB` over budget; `docs/12-tools.md` from `gen:docs`; `docs/05-extending.md` gains "add an agent" and "add a tool" rows; `ARCHITECTURE.md` §6 table rows | `test/scripts/agents-check.test.ts` (temp `agents/` tree): **"a pack whose `latest.json.packHash` differs from its hash fails with the message naming `bun run eval <id>`"**; "a granted tool not in the barrel fails"; `test/scripts/gen-agent.test.ts`: "a generated director pack passes `agents:check` with an empty corpus warning and nothing under src/ changes" | `bun run gen:agent --id colorist --role director --tools read_timeline,propose_edit` makes a folder; `avs skills` lists it; `avs direct colorist "…"` runs it; `git status` shows nothing under `src/` | 5 |
| **S6** | **The trace surface.** `avs trace --tools [--thread\|--run] [--full]`, `GET /api/threads/:id/tools`, the chat card "show the reasoning" → `#/turns/:id` (prompt, retries, decision, tool calls, hashes) | `test/cli/trace.test.ts`: "`--tools` orders by `(seq, attempt)` and prints `instruction <hash> · pack <hash> · attempt n/N`"; `ui/.../turn-page.test.tsx`: "a refused turn shows the model's last answer and the reason" | read the turn, edit the markdown, `bun run eval editor`, try again | 4 |

Dependencies: S1 needs S0; S2 and S3 need S1 and are independent of each other; S4
needs S3 and plan 03 D3's fix table (if D3 has not landed, S4 ships with `fixes.ts` for
the three rules that have mechanical fixes today — `move_imperceptible`, `last_line_short`,
`film_silent` — and lists the rest in `NO_MECHANICAL_FIX`); S5 needs S3; S6 needs S3.

**Names to claim in `docs/SCHEMAS.md`** (`reserved` on S0's first commit): `Tool`,
`ToolMeta`, `ToolContext`, `ToolResult`, `Agent`, `AgentRole`, `AgentBudget`, `Ask`/`Refuse`,
`Decision`, `Observation`, `DirectOptions`/`DirectResult`, `EvalCase`/`EvalResult`,
`toolCalls`/`ToolCall`, `directorTurns`/`DirectorTurn`, `REFUSALS`. **Released** (01's
reservations, now not built): `AgentKinds`/`AgentMeta`, `ToolName`, `AgentTools`,
`InvokeOptions`/`InvokeResult`, `agentCalls`/`AgentCall`, `agentSteps`/`AgentStep`.
`AgentPackFront` gains `role`, `tools`, `budget`, `eval` and `AgentPack` gains `host`.

New gates: `gen:skills --check`, the `agents:check` rules above. New generators:
`gen:tool`, `gen:agent`, `gen:skills`, `gen:rules`. New scripts: `eval`. New CLI:
`tool`, `tools`, `skill`, `skills`, `direct`, `review`, `compare`. New intents: none —
`needs-model` is routed, not replaced. New tables: two. Nothing in `src/pipeline/`.

---

## 13. What could go wrong, and the cheapest experiment that tells us early

The agent-ops eval was unsound in round one, over-corrected in round two, and only round
three gave a usable number. These are proposed in that spirit: small, attributable, one
variable each, recorded whether or not they succeed.

| Risk | Cheapest early test | When |
|---|---|---|
| **13.1 Ollama truncates the director prompt silently.** `chat()` sets no `num_ctx`; the runtime default is version-dependent and smaller than the model's 32 k | ten minutes, no repo code: send the eleven-shot catalogue + rules + examples with a sentinel word at the end and ask the model to repeat the sentinel; then the same with `options.num_ctx: 8192`. If the sentinel is lost at default, `chat()` gains `numCtx` and the local loop sets it; row in `experiments.md` | **before S3; ideally before S0** |
| **13.2 The surface is wrong, and a 7B number would hide it.** | S2's experiment: the twenty utterances through Claude Code via `avs tool …`, scored by eval3's predicates, by hand. If the host scores under ~0.8, fix the tools, not the model. This is the round-one lesson applied in advance | S2 |
| 13.3 The local director produces paralysis again, in a new coat (e.g. `ask` on everything) | the corpus has twelve "clear enough to act" cases where a question is a FAIL (eval3's second block); `asked n/N` is printed; a pack asking > 5/20 fails its own threshold | S3 |
| 13.4 Moving `submitEdit`/`spawnRun` bodies into tools changes behaviour | S1's tests are the existing `test/api/{chat,supervise,run-staleness}.test.ts` unchanged and still green, plus the golden; the chat's `ChatMessage` kinds do not change | S1 |
| 13.5 `render` twice is not a cache hit because the Timeline is not byte-stable | the S1 test asserts it on the mock profile; if it fails, the cause is in `buildTimeline` (a clock, an absolute path) and is a bug worth finding regardless | S1 |
| 13.6 The `# Host` prose and the local `# System` drift into two behaviours | one file; `# System` is shared; `# Host` is only the work loop and tool names; a test asserts `# Host` contains no rule sentence (no line starting with "Never"/"Always") — rules live in `# System` and `rules/` | S2 |
| 13.7 A `tool_calls`/`director_turns` migration breaks a populated manifest | the populated-db migration test (built for `stage_runs.seq`) is extended before the migration is written | S1, S3 |
| 13.8 The decision schema cannot express a tool (nested args) | `test/core/decision.test.ts` asserts every `local: true` tool is expressible; a tool that is not is `local: false` and host-only, which is honest | S3 |
| 13.9 Open-ended direction is worse than the edit number suggests | §10.3's corpus is written before the reviewer is routed anywhere; it stays CLI-only until it clears its threshold | S4 |
| 13.10 The host loops renders or spends GPU unattended | `approval` + `busy` are in the tool, not in the prose; a test per tool; the Work loop says "stop at the card" and the tool refuses if it does not | S1 |
| 13.11 `agent-run.ts` crosses 200 lines | `decision.ts` holds the schema and validation; `agent-run.ts` holds the phase machine (~120); `observe()` (catalogue, counts) is its own file `src/core/observation.ts` | S3 |
| 13.12 qwen's load time makes the chat feel broken | measure load-from-evicted in S3 (`experiments.md` row); if > 6 s, the card says "thinking (loading the model)" from the first `director_turns` row rather than after the answer | S3 |
| 13.13 Ten tools become thirty | a tool needs a generator run, a test and an `experiments.md` row for its first consumer; `agents:check` warns on a tool no pack grants — a tool with no consumer is deleted, not kept (ADR 0011) | S5 |
| 13.14 `.claude/skills/` is not where Claude Code looks, or the convention changes | `gen:skills` is the only file that knows the path; `avs skill <id>` works without it. Verify against the installed host at S2 | S2 |

---

## 14. What cannot be had on this machine, said plainly

- **A frontier director in the box, offline.** No. The chat drives the 7B; frontier
  judgement needs a host attached, and the host is not free. The nearest thing: the same
  tools, the same pack, the same trace, so switching is a profile line and the person's
  choice.
- **A director reasoning during a render.** No: 4.8 GB does not fit beside FLUX. The
  nearest thing: direction happens between renders, which is where it is useful anyway —
  a render is a pure function and there is nothing to decide while it runs.
- **Open-ended "make it awesome".** Unmeasured on a 7B and not promised. The nearest
  thing: the reviewer with the film check as its measure, routed only once its corpus
  clears a threshold, and a host that can read the Timeline whole.
- **Agents that write and run code at render time.** No (plan 04 §7, ADR 0016). The
  nearest thing: typed tools that propose validated values a person reads before GPU is
  spent — which is also what both reference products do, under a frontier model, with a
  person approving the render.
