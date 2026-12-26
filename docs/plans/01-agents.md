# Plan 01 — Agents: a fourth seam, and what flows through it

*Plan only. Nothing here is built. Companion: `02-animation.md`, the capability that
proves the seam. Read this one first; the second assumes it.*

**Written against:** commit `8acb995`, `docs/experiments.md` (the 2026-12-07 agent-ops
section and its correction), ADR 0013, `~/Desktop/hyperframes-reference` (0.10.15),
`~/Desktop/openmotion-reference` (pinned to HyperFrames 0.9.7).

---

## 0. The decision in one paragraph

An **Agent** is a fourth seam beside Model, Step and Renderer: a **stateless**, typed,
model-backed function from a Zod input to a Zod output. Its behaviour is a markdown pack
(`agents/<id>/AGENT.md` + `references/`), which is treated as **source code**: versioned,
diffable, composed by a **prompt manager** that owns the split between the standing
*system instruction* and this turn's *user message*, hashed into `artifactId`, recorded
on every call, and measured by an **eval corpus that ships beside it**. Its powers are a
declared, closed tool list. It is invoked from exactly two doors — a provider's `run()`
and the chat's `replyTo()` — and never drives the pipeline. The deterministic router stays
first; the pipeline stays a content-addressed DAG; the Governor stays one-heavy,
per-process. Every agent's output schema can say `ask` or `refuse`, because a schema that
cannot say "I don't know" answers `{"sections": []}`. The first agent to ship is a
clarifier; the editor agent is enabled the day its eval passes.

---

## 1. What the user asked for, and what the evidence says

The brief: an agent class; one markdown file per agent with capabilities, tools and
prompts; data flowing through them to make the video; a trace of which agent called which,
with input prompt and output; a prompt manager that owns both halves of a prompt; each
agent stateless; the whole thing flawless.

The evidence in this repo, which the design has to answer rather than skip:

| Fact | Where | Consequence |
|---|---|---|
| `routeIntent` handles 36/36 routable utterances with no model, in microseconds, and declines the vague ones | `test/shared/intent.test.ts` | the router stays first; agents take what it declines |
| Round one of the agent-ops experiment scored 6/20 usable — and **the harness was unsound**: `checkOp` forbids any retime below narration and every shot already sits at its floor, so half the corpus ("tighten", "cut it down", "punchier") had no passing answer; the ops array was uncapped; asking was not a legal output; refusals were counted without their reason being printed | `docs/experiments.md`, 2026-12-07 and its correction | **the number is void as evidence about the model. The lesson is the user's: the instruction is the lever.** The rules the model is judged by must be in its instruction, the instruction must be measured by a corpus that shares its prompt, and `ask` must be a legal answer |
| a prompt change that did not change identity reused stale artifacts (`hybrid` 1.1.0) | ARCHITECTURE.md §4 | pack content reaches `artifactId` by construction, not by a version bump someone remembers |
| the script's prompts, the beats prompt and the voice are string literals in three files; nothing owns, versions or diffs them | `shared/script-prompts.ts`, `providers/script/ollama-qwen.ts`, `providers/beats/ollama-qwen-beats.ts` | one place prompts live: the prompt manager |
| `chat()` already sends `system` and `prompt` as two messages, and `recordLlm` already stores both; `avs trace --llm --full` prints them | `shared/ollama.ts`, `pipeline/context.ts` | the plumbing exists; what is missing is ownership |
| qwen's 4.8 GB and FLUX's 6.5 GB do not fit together in 11 GB | `core/governor.ts` | an agent never holds a model its caller is not leasing; the chat invokes no agent while a render is going |
| resume matches units by id; a model choosing boundaries wobbled ids | `beats/split.ts` | an agent never decides unit boundaries |
| ADR 0013: a framework replaces typed contracts and content-addressed resume with its own | `docs/adr/0013` | no framework; agents are typed values plus a ~150-line loop |
| the only way to make a video shorter is to delete a whole shot — `AudioTrack` has no out-point | `core/timeline.ts`, `shared/edit-check.ts` | a real product gap, whoever is driving; IR v2 adds an audio out-point (`02-animation.md` §3.4) so "it's too long" has an honest answer other than "lose a scene" |

---

## 2. The Agent class

### 2.1 Is an agent a stage, a wrapper, or above the pipeline?

**(a) An agent IS a stage.** Rejected: `plan()` must be deterministic so resume can match
unit ids; an agent deciding the next stage's units is the beats-boundary scar at every
stage.

**(b) An agent sits ABOVE the pipeline and drives it** (an orchestrator calling stages as
tools, reasoning between them). Rejected; it is exactly what ADR 0013 protected against.
The DAG's resume is content-addressed and needs no state of its own; an orchestrator with
memory between steps either duplicates that or breaks it, and it puts a 7B in the
critical path of every run.

**(c) An agent is a typed function invoked FROM the two places that already make
decisions** — a provider's `run()` and the chat's `replyTo()`. **Chosen.** The pipeline
keeps executing; the provider keeps owning the lease; the chat keeps owning "one render at
a time". What moves is the *judgement* — voice, shot design, motion direction, what a
vague sentence meant — out of TypeScript literals and hard-coded loops into packs a person
can edit, measure and diff, with every exercise of that judgement recorded.

`ollama/qwen` already is one, with its loop hard-coded. This plan names the shape, gives
it a contract, a pack format, a prompt manager, an eval, a trace and a hash, and lets the
chat use the same shape.

### 2.2 Stateless by construction

The user's requirement, made structural rather than aspirational:

- `Agent<K>` is an object of **pure functions** (`variables()`, `check()`); it has no
  fields, no constructor, no `let` at module scope. (`let loaded` in the Ollama providers
  is a *provider* concern — which model to evict — and stays there.)
- The runtime constructs nothing that outlives one `invoke()`. There is no conversation
  history: a retry is a **new** user message that explicitly includes the rejected answer
  and the reasons, so the "memory" is visible in the trace rather than hidden in a context.
- Spawning passes **typed values** down and gets a typed value back; a child sees no
  parent context, no scratchpad, no shared object.
- No `memory` tool (HyperFrames' `hyperframes memory add` is declined on purpose: a
  preference that changes behaviour without changing a hash is the stale-artifact bug in
  another coat). Standing preferences go in the pack, where they are hashed.
- Consequence that pays: same pack + same input ⇒ **identical prompt bytes**
  (`promptHash`), so a call is replayable, cacheable, evaluable and diffable. The model's
  output can still vary; `seed` is passed to Ollama (`options.seed`) from the unit seed to
  narrow that, and the variance that remains is what the eval measures.

### 2.3 The TypeScript shape

New file `src/core/agent.ts`. Imports only core.

```ts
import type { z } from "zod";

/** Open set, augmented from src/agents/<kind>/schema.ts exactly as StageKinds is. */
export interface AgentKinds {}
export type AgentKind = keyof AgentKinds & string;
export type AgentIn<K extends AgentKind>  = AgentKinds[K] extends { in: infer I }  ? I : never;
export type AgentOut<K extends AgentKind> = AgentKinds[K] extends { out: infer O } ? O : never;

/** Every output union carries these; `withEscape(Answer)` derives the union. */
export const Ask    = z.strictObject({ kind: z.literal("ask"),    question: z.string().min(1) });
export const Refuse = z.strictObject({ kind: z.literal("refuse"), reason: z.string().min(1) });
export function withEscape<T extends z.ZodTypeAny>(answer: T) {
  return z.discriminatedUnion("kind", [answer, Ask, Refuse]);
}

/** Closed set. Adding one is a core edit on purpose. */
export const ToolName = z.enum([
  "model", "artifact.read", "timeline.read", "frames.read",
  "edit.check", "edit.stage", "run.request", "agent.spawn",
]);

export const AgentBudget = z.strictObject({
  calls: z.number().int().positive().max(12),
  seconds: z.number().positive().max(120),
  depth: z.number().int().min(0).max(2).default(1),
});

/** A prompt variable: where its value comes from decides which half may use it (§3.3). */
export const VariableSpec = z.strictObject({
  scope: z.enum(["run", "turn"]),
  description: z.string().min(1),
});

/** Front matter of agents/<id>/AGENT.md. */
export const AgentMeta = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u),
  kind: z.string().min(1),
  description: z.string().min(1),
  model: z.strictObject({ id: z.string().min(1), ramGB: z.number().nonnegative(), heavy: z.boolean(), temperature: z.number().min(0).max(2).default(0.2) }),
  tools: z.array(ToolName).default([]),
  agents: z.array(z.string()).default([]),
  budget: AgentBudget,
  variables: z.record(z.string().regex(/^[a-z][a-zA-Z0-9]*$/u), VariableSpec).default({}),
  references: z.array(z.string()).default([]),
  rules: z.array(z.string()).default([]),      // generated rule files this pack includes (§3.5)
  version: z.string().default("1.0.0"),
});

/** A loaded pack: the two templates, the references, and the hash of all of it. */
export interface AgentPack {
  readonly meta: AgentMeta;
  readonly system: string;      // the "# System" section: standing character and rules
  readonly user: string;        // the "# User" section: this turn's data, as a template
  readonly references: Readonly<Record<string, string>>;
  readonly rules: Readonly<Record<string, string>>;
  /** hashJson({ meta, system, user, references, rules }). Reaches artifactId (§6). */
  readonly packHash: string;
}

/** The contract. One file per agent in src/agents/<kind>/agent.ts, from gen:agent. */
export interface Agent<K extends AgentKind> {
  readonly kind: K;
  readonly io: { readonly in: z.ZodType<AgentIn<K>>; readonly out: z.ZodType<AgentOut<K>> };
  /** Typed input -> the named variables the pack's templates interpolate. Pure. */
  variables(input: AgentIn<K>): Readonly<Record<string, string>>;
  /** Domain checks beyond the schema. Returns issues the retry prompt will quote, or []. */
  check?(output: AgentOut<K>, input: AgentIn<K>, tools: AgentTools): ReadonlyArray<string>;
}
```

Note what the agent does **not** own: the wording of either prompt half. `variables()`
extracts data; the pack's templates say how it reads. That is what makes a prompt change a
pack change (hashed) rather than a code change (invisible to the cache).

`AgentTools` (`src/core/agent-tools.ts`) is the object the runtime hands an agent: one
method per **granted** tool, every method recorded as a step. A method for an ungranted
tool throws `agent <id> was not granted <tool>` — enforced at the one place tools are
reached, not by convention.

| | `Provider<K>` | `Stage<K>` | `Agent<K>` |
|---|---|---|---|
| owns | a model and how to call it | units and their order | a judgement, as a measured pack |
| input | a batch of units | upstream artifacts | one typed value |
| output | per-unit results, streamed | units for downstream | one typed value, or ask / refuse |
| leased by | the pipeline | — | its caller (§7) |
| recorded as | `artifacts` | `stage_runs` | `agent_calls` + `agent_steps` |
| registered | generated barrel | generated barrel | generated barrel (§2.4) |

### 2.4 Registry: generated, not discovered

The TS half (`src/agents/<kind>/{schema.ts,agent.ts,eval.ts}`) is emitted by
`bun run gen:agent --kind <name>` and registered in the generated barrel (ADR 0003: a
runtime glob cannot survive `bun build --compile` and hides registration in behaviour).
The pack half (`agents/<id>/`) is **data**, read at run time like `profiles/*.yaml`;
`bun run agents:check` (§3.6) fails the build when the halves disagree. `gen:agent` emits
both halves, the eval skeleton and the test stub, for the reason `gen:provider` does.

---

## 3. Instructions are source code: the pack and the prompt manager

### 3.1 What the reference repos do with markdown folders, and what is live for us

Both repos keep one folder per capability, a front-matter'd `SKILL.md`, and `references/`
files the skill names. **HyperFrames**: front matter is `name` + `description`; the body is
imperative prose; a "What to read" table defers to `references/*.md`; other skills are
named `/slash-name`. **OpenMotion**: richer front matter (`triggers`, `license`, an `od:`
block with `category`, `upstream`, `example_prompt`); `catalog.json` is generated from it;
skills name each other by bare name. Their `Motion.md` is a spec beside an HTML example —
our Timeline IR with a face.

Those files are **live** for them because a general model reads them at run time. For
us, only what code reads is live. So:

| Candidate | Live? | Decision |
|---|---|---|
| the pack defining an agent's instruction, model, tools, budget, variables | live — read, composed, hashed, measured | **adopt** |
| `VOICE`, `shotSystemPrompt`, the beats `style` literal moved into packs | live once those providers are agent-backed | **adopt; it is the first slice** |
| an animation-direction pack | live via the `direction` agent | **adopt** (`02-animation.md` §5) |
| a `SKILL.md` for the renderer, router or Governor | decoration | **decline**; that is `docs/` |
| `triggers:` lists choosing when an agent applies | would duplicate `intent.ts` undisciplined | **decline**; `routeIntent` decides |
| a catalog generated from front matter | useful for `avs agents` and the UI | **adopt** as `gen:docs` output |

Cost: a loader, a composer, a front-matter schema, one gate, one generator, and the risk of
behaviour in two places. The mitigation is a rule with a gate behind it: **a pack holds
prose and settings and never code; code never holds a prompt** — `scripts/conventions.ts`
gains a grep that fails on a string literal over 160 characters containing `You ` under
`src/providers/`, `src/shared/` or `src/agents/`.

### 3.2 Layout

```
agents/
  narrator/                kind: narrator        provider agent/narrator  (script stage)
    AGENT.md
    references/voice.md
    references/grounding.md
    rules/                 GENERATED, never hand-edited (§3.5)
    eval/cases.yaml        the corpus (§4)
    eval/results/latest.json
  shot-designer/           kind: shot-designer   provider agent/shot-designer (beats stage)
  clarifier/               kind: clarifier       chat door: vague utterance -> ask | refuse
  editor/                  kind: editor          chat door: vague utterance -> ops | ask | refuse; enabled by its eval
  direction/               kind: direction       generate door: topic + words -> Direction (02-animation §5)
```

### 3.3 The prompt manager (`src/core/prompt.ts`)

A prompt is two things, and the architecture enforces which is which.

- The **system instruction** is the agent's standing character and the rules it is judged
  against. It may interpolate only `run`-scoped variables (constant across a run:
  `language`, `canvas`, `targetMinutes`). It is what you compare between two runs.
- The **user message** is this turn's data: the shot catalogue, the topic, the outline so
  far, the person's sentence, the previous rejected answer. It interpolates `turn`-scoped
  variables. It is what you read to see what the model was looking at.

A system instruction that embeds turn data cannot be compared or reused; a user message
carrying standing rules repeats them on every call and drifts. So `agents:check` rejects a
`{{turnVar}}` in `# System` and warns on a `{{runVar}}` in `# User`.

```ts
export const PromptTemplate = z.strictObject({
  system: z.string().min(1),
  user: z.string().min(1),
  variables: z.record(z.string(), VariableSpec),
});

export interface ComposedPrompt {
  readonly system: string;
  readonly user: string;
  /** hash of the rendered system text: "which instruction produced this video" */
  readonly instructionHash: string;
  /** hash of both rendered halves: the exact bytes sent */
  readonly promptHash: string;
}

/** Throws on an undeclared, unsupplied or wrongly-scoped variable. Never renders `undefined`. */
export function compose(pack: AgentPack, vars: {
  run: Readonly<Record<string, string>>; turn: Readonly<Record<string, string>>;
}): ComposedPrompt;

/** A new user message for a retry: the data again, then the rejected answer and why. */
export function composeRetry(prev: ComposedPrompt, rejected: string, issues: ReadonlyArray<string>): ComposedPrompt;
```

**Template syntax:** `{{name}}` only. No conditionals, no loops, no filters. Why: a template
with logic is code that nothing tests; the one place logic belongs is `Agent.variables()`,
which is TypeScript with a test. `{{#if}}` requests are answered by adding a variable whose
value is the already-decided text. A reference file is included by the manager under a
`## <name>` heading in declaration order, after the system body; a rule file (§3.5) the
same, under `## Rules`. The pack file format:

```md
---
id: clarifier
kind: clarifier
description: Turns an edit instruction the router declined into one precise question or a refusal naming what would work. Never an edit.
model: { id: qwen2.5:7b-instruct, ramGB: 4.8, heavy: true, temperature: 0.2 }
tools: [timeline.read, edit.check]
budget: { calls: 2, seconds: 20, depth: 0 }
variables:
  language:    { scope: run,  description: ISO 639-1 of the video }
  shots:       { scope: turn, description: one line per shot — number, length, floor, first words }
  instruction: { scope: turn, description: what the person typed }
references: [examples.md]
rules: [edit-ops.md]
---
# System
You help edit a narrated video made of still shots, in {{language}}. You do not
make edits. You answer with exactly one of `ask` or `refuse` … (prose)

# User
Shots:
{{shots}}

Instruction: {{instruction}}
```

### 3.4 Recording and diffing

`chat()` already sends both halves and `recordLlm` stores both. Additions:

- `llm_calls` gains nullable `agent_call_id`, `instruction_hash`, `prompt_hash`.
- `agent_calls` carries `pack_hash` and `instruction_hash`.
- `avs trace --prompts --diff <runA> <runB>`: for each stage/agent, if `instruction_hash`
  differs, print a unified diff of the two rendered system instructions; if equal, say so.
  The most useful debugging view this product can have, nearly free once prompts are data.
- `avs trace --llm --full` keeps printing `SYSTEM:` / `PROMPT:` / `RESPONSE:`; it now also
  prints `instruction <hash> · pack <hash> · attempt n/N`.

### 3.5 The rules of the system are IN the instruction, generated from the code that enforces them

The model cannot infer that a shot cannot be shorter than its narration, or that
shortening means cutting. Whatever an agent is judged against must be stated in its
instruction — and if a human writes that paragraph it drifts from `checkOp` the first time
`checkOp` changes. So rule files are **generated**:

- `OpRefusal.code` in `shared/edit-check.ts` becomes a table `REFUSALS` with `code`,
  `rule` (one sentence for a model: "A retime below a shot's narration length is refused;
  to shorten, cut the shot."), and the existing `message` builder. `checkOp` reads the
  table; `bun run gen:rules` writes `agents/<id>/rules/edit-ops.md` for every pack that
  lists it, with `--check` as a gate. Same for `MOTION` presets (names and what they do)
  and for the `EditOp` vocabulary itself (verbs and their arguments).
- The per-shot **floor** (narration length) goes in the catalogue line each shot gets in
  `{{shots}}` — the thing round one never told the model.
- A rule file is part of `packHash`, so regenerating one invalidates what it should.

### 3.6 The gate: `bun run agents:check`

Fails when: a pack's front matter does not parse; `kind` has no `src/agents/<kind>/schema.ts`
or vice versa; a listed reference or rule is missing, or a file under `references/` is
unlisted (unlisted means unhashed — the exact bug this is for); a `rules/` file differs
from what `gen:rules` would write; a `{{var}}` is undeclared, or a turn variable appears in
`# System`; a tool is not in `ToolName`; a spawned id has no pack, or its model is heavy and
differs from the parent's; the spawn graph has a cycle or exceeds depth 2; a pack granted
`edit.stage` or `run.request` has an output schema without the escape branches; **a pack
has no `eval/cases.yaml`, or `eval/results/latest.json` was produced for a different
`packHash`** (§4).

Test first: `test/scripts/agents-check.test.ts` builds a temp `agents/` tree and asserts
each rule's message, before the checker exists.

---

## 4. Every agent ships its own eval

An instruction with no measurement beside it is a guess nobody can refute; round one was
a harness whose prompt was not the product's prompt. So the eval runs **through the prompt
manager and `invoke()`**, with the pack that ships.

**Corpus** — `agents/<id>/eval/cases.yaml`, one entry per case:

```yaml
- id: punchier
  input: { instruction: "make it punchier", timeline: fixtures/eval/eleven-shots.json }
  expect:
    kind: [ops, ask]            # any of these is a pass for the kind check
    ops: { max: 3, any: [{ op: cut }, { op: retime }] }
    ask: { namesShot: true }    # a question must name a shot number or offer two concrete alternatives
- id: rain-breathe
  input: { instruction: "let the rain shot breathe", timeline: fixtures/eval/eleven-shots.json }
  expect: { kind: [ops], ops: { max: 1, all: [{ op: retime, shot: 7 }] } }
```

`input` is the agent's `AgentIn` (file references resolved by the runner); `expect` is a
small declarative shape checked by `src/core/agent-eval.ts`; anything it cannot express
goes in `src/agents/<kind>/eval.ts` as a named `judge(case, output)` the case refers to by
name. Every op is additionally passed through `checkOp` with the **reason printed** on
refusal — the omission that let round one's wrong headline survive.

**Runner** — `bun run eval <agent> [--cases id,id] [--repeat 3] [--model id]`. Refuses
while `live.list()` shows a render (one heavy model). Prints one line per case like the
experiment script (`ok | ask | FAIL  2.1s  2 ops (2 valid)  make it punchier  [reason]`),
then: `usable n/N`, `shaped n/N`, `asked n/N`, `p50/p95 seconds`, `packHash`, `model`.
Writes `agents/<id>/eval/results/latest.json` (`{ packHash, model, date, usable, shaped,
asked, p50, p95, cases: [...] }`) and the previous latest to `history/<date>.json`, and
prints a ready row for `docs/experiments.md`. With `--repeat`, variance across repeats is
the honesty number: a case that passes 1/3 is not a pass.

**Gate** — `agents:check` fails when `latest.json.packHash !== packHash`: an instruction
that changed without a re-run is as uncomfortable as a provider whose behaviour changed
without a version bump. CI has no Ollama, so the result file is committed with the pack
change; `avs doctor` says when it is stale locally.

**Enablement** — each pack's `# System` is judged by its own threshold recorded in
`eval/cases.yaml`'s header (`threshold: { usable: 0.6 }`); a pack granted `edit.stage` whose
latest result is under its threshold fails `agents:check`. That is how "the editor agent is
enabled when its eval passes" is a gate rather than a sentence.

---

## 5. Tools and powers

| Tool | What it does | Recorded as | Granted to |
|---|---|---|---|
| `model` | one `chat()` with the composed prompt, the JSON schema derived from `io.out` (a `zodToJsonSchema` restricted to our `JsonSchema` subset: objects, arrays with `maxItems`, enums, numbers, strings; the output union as a `kind` enum plus optional fields), temperature and seed | `llm_calls` row (+ hashes); one step | every agent |
| `timeline.read` | the current run's Timeline + `shotFacts()` with floors | step | clarifier, editor, direction, reviewer |
| `artifact.read` | `outOf()` an artifact in this run by `(stage, unitId)` | step | shot-designer (the script), reviewer |
| `frames.read` | the paths `/frames` lists — paths only, never pixels | step | reviewer |
| `edit.check` | `checkOp` with reason | step | clarifier, editor |
| `edit.stage` | commit `EditOp[]` as `edit_nodes`, `evidence: "model:<id>@<packHash>"` | step + nodes | editor, once its eval passes |
| `run.request` | job submission: `spawnRun` / `submitEdit`, answered 202 | step + run row | direction, chat door only |
| `agent.spawn` | invoke a child from `agents:`, budget subtracted, same lease | child `agent_calls` row | direction → reviewer, later |

Not tools, on purpose: write an artifact (only a provider persists); run a stage inline
(option (b)); shell, network, arbitrary files; memory.

---

## 6. Orchestration and the trace

### 6.1 The loop (`src/core/agent-run.ts`)

```
invoke(agent, pack, input, tools, budget, record):
  prompt = compose(pack, { run: runVars, turn: agent.variables(input) })
  for attempt in 1..budget.calls while elapsed < budget.seconds:
    raw = tools.model(prompt, schema(io.out), seed)        # llm_calls row, step row
    parsed = io.out.safeParse(tryJson(raw))                # malformed -> issues
    if parsed.ok and parsed.kind in {ask, refuse}: return it   # honest non-answers end the loop
    issues = parsed.ok ? (agent.check?.(parsed, input, tools) ?? []) : [parse error]
    if issues.length == 0: return parsed
    prompt = composeRetry(prompt, raw, issues)             # the reasons are IN the next user message
  return { kind: "refuse", reason: "no valid answer: " + issues }    # status: exhausted
```

Started by a provider's `run()` (per unit, inside its lease) or `replyTo()`'s agent branch
(once per utterance); nothing else. Hand-off is only `agent.spawn`, recursive, same
`record`, budget subtracted, typed value in and out. Termination: valid, ask, refuse, or
exhaustion — exhaustion is a `refuse` with `status: exhausted`, never a default. The chat
door caps `seconds` at 20 regardless of the pack.

### 6.2 The trace

Two tables in `src/core/db/agents-schema.ts`, plus three nullable columns on `llm_calls`.

```ts
export const agentCalls = sqliteTable("agent_calls", {
  id: text("id").primaryKey(),                 // hashJson({ runId|threadId, seq, agentId, input })
  runId: text("run_id"), threadId: text("thread_id"), parentCallId: text("parent_call_id"),
  seq: integer("seq").notNull(),               // recorded order, not inferred from the clock
  agentId: text("agent_id").notNull(),
  packHash: text("pack_hash").notNull(), instructionHash: text("instruction_hash").notNull(),
  model: text("model").notNull(),
  door: text("door").notNull(),                // "provider:<id>" | "chat"
  unitId: text("unit_id"),
  input: text("input").notNull(), output: text("output"),
  status: text("status").notNull(),            // ok | ask | refuse | exhausted | error
  attempts: integer("attempts").notNull(), durationMs: integer("duration_ms").notNull(),
  costUsd: real("cost_usd").notNull().default(0),
  artifactId: text("artifact_id"), editNodeId: text("edit_node_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("agent_calls_run").on(t.runId, t.seq), index("agent_calls_parent").on(t.parentCallId)]);

export const agentSteps = sqliteTable("agent_steps", {
  id: text("id").primaryKey(), callId: text("call_id").notNull(), seq: integer("seq").notNull(),
  tool: text("tool").notNull(), input: text("input").notNull(), output: text("output"),
  ref: text("ref"),                            // llm_calls.id for model; child call id for spawn
  durationMs: integer("duration_ms").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [index("agent_steps_call").on(t.callId, t.seq)]);
```

"Which agent called which, one by one, input prompt and output" is `agent_calls` ⋈
`agent_steps` ⋈ `llm_calls` ordered by `(call.seq, step.seq)`. Reached from `avs trace
--agents [--run|--thread] [--full]`, `GET /api/runs/:id/agents`, `GET
/api/threads/:id/agents`, and a chat card: every `ask`/`refuse` reply carries
`agentCallId` and "show the reasoning" opens `#/agents/:callId` — prompt, retries, what was
rejected and why, the pack hash. Read it, edit the markdown, run the eval, re-run. ADR 0010
holds: tables, not logs; `agent_calls.artifactId` ties a call to the manifest; nothing in
the pipeline reads `agent_steps`, so pruning it cannot affect resume.

---

## 7. Caching: what gets hashed, precisely

`artifactId` hashes nine fields. The pack must reach one or a prompt edit silently reuses
old artifacts — the single most likely bug in this design because the output stays
plausible. **Decision: `packHash` reaches `paramsHash` through one optional contract
method.**

```ts
// src/core/provider.ts
/** Material beyond the profile's params that decides the output, hashed into paramsHash.
 *  An agent-backed provider returns its pack hash. Without this, editing a prompt reuses
 *  artifacts the old prompt made (the meta.version scar). */
identity?(params: P): unknown;
```

`bind()` in `pipeline/resolve.ts`: `paramsHash: hashJson({ params, identity: provider.identity?.(params) })`.
Rejected: a hand bump of `meta.version` (the bug we shipped); reading the pack at module
import to compute `version` (filesystem work in the registry barrel on every command);
putting the hash in unit input (stages do not know agents); a tenth `ArtifactIdentity`
field (`paramsHash` already means "the settings that decide the output"). Three consumers
justify the method (ADR 0011, the `weights()` precedent): `agent/narrator`,
`agent/shot-designer`, `agent/direction`.

`packHash` covers normalised front matter, both templates, every reference and rule file.
It does not cover model weights (`model.id` is in the front matter; a swap changes it).
Run-scoped variables are already in the unit input. Chat-door calls produce values, not
artifacts; their pack and instruction hashes go on the `agent_calls` row and in
`edit_nodes.evidence`.

Test first: "editing `agents/shot-designer/references/style.md` changes
`bind(provider).paramsHash` and no other provider's" — before `identity()` exists.

---

## 8. The Governor, when the caller is an agent

- **Provider door.** The agent-backed provider's `ramGB`/`heavy` come **from the pack's
  `model`**; the pipeline leases as for `ollama/qwen`. A spawn tree is one lease: a child
  on a different heavy model is a gate failure. `unload()` evicts via `keep_alive: 0`.
- **Chat door.** The server has no Governor and sees a render's FLUX only through
  `live.list()`, so **if `busy`, no agent is invoked** — `refused: "a render is going; ask
  again when it finishes"`. Otherwise a long-lived server-side `Governor` leases the pack's
  `ramGB`, so two utterances in flight cannot both load a 7B. `keep_alive: 2m` as now.
- `budgetGB` stays 11; a pack whose model exceeds it is refused at load with the budget.

---

## 9. Determinism and the hybrid

Keep `routeIntent` first, always. Agents take only what it returns as `unknown`, plus the
generation-time judgements whose latency hides inside a render.

| Part | Who | Why |
|---|---|---|
| clear commands, numbers, quoted words, ordinals | router | exact, free, 36/36 |
| a vague edit | clarifier → ask or refuse; **editor → ≤ 3 ops, when its eval passes** | the instruction is the lever; the eval decides when it is good enough |
| narration voice, sections, critique | narrator pack (today's `ollama/qwen` loop) | already model work; now editable, measured, traced |
| what each shot shows | shot-designer pack (today's `ollama/qwen-beats`) | same |
| look, pacing, motion for an animated run | direction pack | `02-animation.md` §5; deterministic defaults when absent or refusing |
| review of a render | reviewer, later, opt-in | findings, not edits |
| timing arithmetic, cursor, captions, render | code | deterministic by design |

Nothing the router handles today is given up. What is added is slower and sometimes
wrong, and the design makes that visible and measurable rather than hidden.

---

## 10. Reliability: never a silent wrong video

1. Constrained output always; enums for every closed choice; `maxItems` where a count
   matters.
2. Schema validation, then domain validation, both quoted back in the retry message.
3. The escape branches are always legal — "it can only return JSON" is exactly why the
   question must have a shape.
4. The rules are in the instruction, generated from the code that enforces them.
5. Bounded retry, then an honest stop: `ok: false` for the unit (next provider in the
   chain, or the run stops with the reason) or a `refused` card with the trace link.
6. Values only: `EditOp` and the compose fold, `ScriptOut`, `Direction`; never a mutation.
7. Grounding stays mechanical on narrator output; a pack cannot opt out.
8. Every pack has an eval, and a stale eval fails the build.

---

## 11. Slices (track A). Each ends green and shows something.

| # | Slice | First failing test | Visible | Size |
|---|---|---|---|---|
| A0 | Round two of the ops experiment is already queued (`agent-ops-eval2.ts` (script removed 2026-12-26, see git history)). Record it. Then: **the prompt manager with no new capability.** `core/prompt.ts` (compose, composeRetry, hashes), `core/agent-pack.ts` (loader), `agents/narrator/` and `agents/shot-designer/` packs holding today's literals verbatim, `ollama/qwen` and `ollama/qwen-beats` composing through the manager (still Ollama providers; no agent runtime yet), `llm_calls` hash columns, `avs trace --prompts --diff`. | `test/core/prompt.test.ts`: "an unsupplied variable throws, never renders undefined"; "a turn variable in # System is rejected"; `test/providers/prompt-migration.test.ts`: **"same topic, same seed: the artifactId of script and beats is identical before and after the migration"** (mock model with a recorded response; the prompt bytes must be byte-identical) | `avs trace --prompts --diff` between two runs shows "instructions identical" or the diff | 1½ days |
| A1 | `Provider.identity()` + `bind()`; `agents:check`; `gen:rules` with the `REFUSALS` table; `gen:agent`; `conventions` prompt grep | `test/pipeline/identity.test.ts`: "editing style.md changes beats' paramsHash only"; `test/scripts/agents-check.test.ts` per rule; `test/scripts/gen-rules.test.ts`: "the generated edit-ops.md names every refusal code" | run card: `beats · ollama/qwen-beats · pack 3fa1c2`; a prompt edit + `avs redo beats` regenerates beats only | 1 day |
| A2 | `core/agent.ts`, `agent-run.ts`, `agent-tools.ts`, `agent-eval.ts`, `bun run eval`; first pack `agents/clarifier/` with its corpus; chat door (`replyTo` → `unknown` → clarifier when not busy); `ChatMessage` kinds `ask`, `refuse` with `agentCallId` | `test/core/agent-run.test.ts`: "a shape-valid, domain-invalid answer is retried once with the issues, then refused" (fake model); `test/api/chat-reply.test.ts`: "`make it punchier` with a run and not busy yields ask"; "not invoked while busy"; `test/core/agent-eval.test.ts`: "a case passing 1/3 repeats is reported as failing" | "make it punchier" gets a question back; `bun run eval clarifier` prints its number | 2 days |
| A3 | Trace tables, migration (populated-db check), `avs trace --agents`, `/agents` routes, `#/agents/:callId` page | `test/core/agent-trace.test.ts`: "a spawn records parentCallId and ordered steps"; migrations test extended | the trace page shows prompt, retries, answer, hashes | 1½ days |
| A4 | `agent/shot-designer` and `agent/narrator` providers via `gen:provider` (the loop becomes `invoke`s with `check`s — "an outline needs ≥ 2 sections" is the `{"sections": []}` fix); old providers removed after a parity run | `test/providers/script-agent.test.ts`: "an empty outline is retried with the reason, then falls to the next provider" | `avs trace --agents` shows the script's calls as a tree | 1½ days |
| A5 | `agents/editor/` with its corpus and `threshold: { usable: 0.6 }`; `edit.stage` granted; `maxItems: 3`; enabled by `agents:check` only when `latest.json` passes | `test/api/chat-reply.test.ts`: "a staged model edit carries the pack hash in its evidence"; `test/scripts/agents-check.test.ts`: "a pack under its threshold with edit.stage fails" | a vague instruction stages ≤ 3 ops you read before rendering | 1 day |
| A6 | `agents/direction/` | `02-animation.md` | there | — |

Names to claim in `docs/SCHEMAS.md` (`reserved` on A0's first commit): `PromptTemplate`,
`ComposedPrompt`, `VariableSpec`, `AgentKinds`/`AgentKind`, `AgentIn<K>`/`AgentOut<K>`,
`Agent<K>`, `AgentMeta`, `AgentPack`, `AgentBudget`, `ToolName`, `Ask`/`Refuse`,
`AgentTools`, `InvokeOptions`/`InvokeResult`, `EvalCase`/`EvalResult`, `agentCalls`/
`AgentCall`, `agentSteps`/`AgentStep`, `REFUSALS`, `ClarifierIn`/`ClarifierOut`,
`EditorIn`/`EditorOut`, `ShotDesignerIn`/`ShotDesignerOut`, `NarratorIn`/`NarratorOut`,
`DirectionIn`/`Direction`.

New gates: `agents:check`, `gen:rules --check`, the prompt grep. New generators:
`gen:agent`, `gen:rules`. New script: `eval`. Boundaries: `src/agents/` imports core and
shared only; providers reach an agent by kind through `ctx.agentsFor(kind)` (mirrors
`providersFor`, one `RunContext` addition).

---

## 12. ADR 0016 — Agents are a fourth seam; supersedes 0013

```
# 0016 Agents: a stateless fourth seam whose instructions are source code — supersedes 0013
Status: accepted (supersedes 0013)

Decision: An Agent<K> is a stateless, typed function from a Zod input to a Zod output.
Its behaviour is a markdown pack (agents/<id>/AGENT.md + references/ + generated rules/)
composed by a prompt manager that owns the split between a standing system instruction
(run-scoped variables only) and a per-turn user message, hashed into artifactId through
Provider.identity(), recorded on every call in agent_calls / agent_steps / llm_calls with
instruction and prompt hashes, and measured by an eval corpus beside the pack that must be
current for the build to pass. Powers are a closed tool list. Agents are invoked from
exactly two places — a provider's run() and the chat's replyTo() — and never drive the
pipeline. The deterministic router runs first. Every output schema admits ask and refuse.
The first shipped agent clarifies; the editor agent is enabled by its eval.

Why: The product owner wants judgement — voice, shot design, motion direction, review,
vague edits — editable by a person, measurable, and auditable call by call. String
literals in three files and a hard-coded loop give none of that. Lower-tier models can
orchestrate when the instruction is right; what was missing was ownership of the
instruction, not model capability.

What 0013 protected, restated honestly, and how this answers it:
- "A framework replaces Provider/Stage with its own contracts." No framework; those
  contracts are untouched. Agent<K> is ~150 lines of loop entered through two doors that
  already existed.
- "Graph-state replay is worse than content-addressed resume." The pipeline still
  resumes from artifacts. Agents are stateless; a retry carries its reasons in the next
  message, visible in the trace; packHash is in paramsHash, so an instruction edit
  invalidates exactly what it should and nothing is stale by accident.
- "Every step's inputs and outputs are known ahead of time." Still true: AgentIn/Out are
  Zod, the model is constrained to the output schema, and the escape branches make
  "I don't know" a typed value instead of an empty array.
- 0013's caution was not baseless, and the first measurement of it was unsound: round one
  (2026-12-07) scored 6/20 usable against a harness whose rules the model was never told
  and whose op set could not express half the corpus. The remedy is structural — rules
  generated into the instruction, a cap on ops, ask as a legal answer, an eval that shares
  the shipped prompt, a gate on its staleness — not a verdict on the model.

Consequence: core gains prompt.ts, agent.ts, agent-pack.ts, agent-run.ts, agent-tools.ts,
agent-eval.ts and db/agents-schema.ts; Provider gains identity(); RunContext gains
agentsFor(); check gains agents:check, gen:rules --check and a prompt-literal grep;
gen:agent, gen:rules and eval exist. Prompts may not live in src/. A pack with no eval, or
a stale one, fails the build. A child agent may not use a different heavy model than its
parent. The chat invokes no agent while a render is going. Nothing in src/pipeline/ knows
an agent exists.
```

---

## 13. What could go wrong, and the cheapest experiment

| Risk | Cheapest early test |
|---|---|
| the migration (A0) changes a prompt byte and every cached script goes stale | the identical-artifactId test, run against the real manifest's latest run before merging |
| the clarifier asks useless questions | its corpus scores questions by "answerable in ≤ 8 words the router then accepts"; threshold 0.7 |
| 7.7 s a turn is too slow for a chat box even when right | measure p50 at `calls: 1`; if > 6 s, stream the question (`stream: true` is a client change) |
| the pack hash invalidates too much | correct behaviour; the run card says "instruction changed; regenerating script, 11 units reused" |
| two processes reach for qwen | the `busy` refusal; test "clarifier is not invoked while live.list() has a running run" |
| a pack grows into a second codebase | no code in packs (gate); `{{name}}` only; logic in `variables()` with a test |
| `gen:rules` drifts from `checkOp` | `checkOp` reads the same `REFUSALS` table the generator reads; `--check` is a gate |
| the eval corpus overfits the pack (same person writes both) | `--repeat 3`, variance reported; add the deliberately-vague 8 from `intent.test.ts` to every editing corpus |
| `agent-run.ts` over 200 lines | loop ≈ 90, retry composition lives in `prompt.ts` |
