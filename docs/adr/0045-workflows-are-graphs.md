# 0045 A workflow is a graph, and a recipe is a profile with wires

Status: accepted (owner, 2026-12-27). Extends ADR 0010 and 0016; supersedes none.

Decision: the pipeline is shown, edited and saved as a graph. A node is a stage, a wire is one entry of a stage's `upstream`, a node's tool is its provider chain, and its settings are that provider's params. A saved graph is a **recipe**: a profile file with one more key, `wires`. The engine stays `runPipeline`; it gains one filter. The chat and the hand change a recipe through the same typed ops.

## Why this shape

The graph is already in the code. 20 stages each declare `upstream` (`src/core/stage.ts`), `topoSort` orders them, a profile picks each stage's tool and settings, and the manifest reuses any unit whose input, tool, version and settings are unchanged. What is missing is a picture of it, a way to change it without editing YAML, and a place to save the result. So nothing here is a second engine: the recipe is read into a `Profile`, and the run is the run we have.

Rejected: a new recipe format with free node ids, ports and positions (ComfyUI's and n8n's shape). It would need a second loader, a converter for 19 profiles and an executor that walks ports. We have one implementation of each node kind and no film that needs two nodes of one kind, so that is a factory for one product (ADR 0011).

## What was read, and what is taken

Cloned to `~/Lab/refs/oss/` on 2026-12-27, read only, nothing copied.

| Project | Licence | Taken | Not taken |
|---|---|---|---|
| ComfyUI (`execution.py`, `comfy_execution/`) | GPL-3.0 | A type is a name, and a wire is legal when the names match (`validate_node_input`). Check the whole graph before queueing and answer per node. One catalogue endpoint (`/object_info`) the UI draws every node from. Events `executing` / `executed` / cached. | Two files for one graph (UI JSON and API JSON). Its cache key hashes a node's ancestors; ours hashes the real input, which reuses more. |
| ComfyUI_frontend (LiteGraph) | GPL-3.0 | Nothing but the look: typed slots, a refused wire snaps back. | The library. It is Vue and GPL. |
| n8n (`packages/workflow`, `execution-engine`) | Sustainable Use (not open source) | A node can be switched off and stay in the file (`disabled`). The run view keeps each node's inputs and outputs. Pinned data, which our cache and `avs redo --from-run` already are. | Expressions (`={{ }}`): a setting here is a plain value. Any code. |
| xyflow / React Flow 13 (`packages/react`) | MIT | The UI library, as a dependency: custom node components, `isValidConnection` to refuse a wire, nodes and edges given from our state. | Its layout add-ons. Columns come from topo depth, about 15 lines. |

## The recipe file

A recipe is a `Profile` plus optional `wires`. Every `profiles/*.yaml` is therefore a recipe today, unchanged: decision 3 costs nothing.

```yaml
id: juno-one-take          # recipes/juno-one-take.yaml
route:                     # a node exists when its stage is routed (or is pure); [none] switches it off
  script: [ollama/qwen, fixture]
  beats:  [ollama/h3-shots]
  tts:    [mlx/maya2, mlx/kokoro, mock/tts]
  video:  [sdcpp/minimax-h3]
  upscale: [none]
  render: [browser/hyperframes]
providers:                 # a node's settings, checked by that provider's own Zod `params`
  sdcpp/minimax-h3: { model: turbo, takes: 1, quality: preview }
wires:                     # optional. Absent: every wire the stages declare.
  finish: [beats, video]   # present for a node: exactly these inputs, a subset of its `upstream`
```

- **Where**: `profiles/` stays hand-written. The app writes only to `recipes/<id>.yaml`, never over an existing file without being asked, and never into `profiles/`. `--profile <id>` looks in `recipes/` first.
- **Versioned** by git. The app does not commit. A run from a changed recipe runs a copy of it named by content (`recipes/.work/<hash>.yaml`, not in git), and that id is the run's `profileId`, so `avs redo` reads the same copy after the thread's recipe has moved on.
- **Not in it**: the story, pictures, characters, series bible. Those are the film (decision 1). No node positions: the layout is computed. Add `layout:` when someone drags a node and wants it kept.
- **One node per stage kind, for milestone 1 only.** `produced` in `runPipeline` is keyed by kind. The owner wants full ComfyUI / n8n-style graphs, so lifting this is the **next milestone**, not a maybe: a `nodes:` map (`<node id>: { kind, tools, settings }`), wires between node ids, and `produced` keyed by node id. It gets its own ADR, and a recipe without `nodes:` keeps meaning one node a kind.

## How a recipe becomes a run

`loadRecipe(id)` finds it and `loadProfile` parses it. `runPipeline` changes in one place: a stage's inputs become `inputsOf(profile, stage)`, its `upstream` filtered by `wires[stage.kind]` when that is present. Nothing else moves. Reuse (decision 7) is the manifest's `artifactId`, which already hashes input, provider, version and params.

## Type rules for wires

- A node's output type is its stage kind (its `io.out` schema). A node's inputs are its `upstream` list, each typed by the kind it names.
- A wire `A -> B` is legal only when `A` is in `B.upstream`. Anything else is refused with the reason: "`render` takes `compose`, not `tts`".
- An input is **required** unless the stage lists it in a new field, `optional`. Cutting a required wire is refused. The default is required because a stage that plans from missing input fails late and badly; each stage opts in after a test shows it plans without that input.
- A node with a required input whose source is off (`[none]` or unrouted) is refused before the run, by node. Today that is found by the run failing.
- A tool is legal on a node only when it is a registered provider of that stage. Settings are parsed by the provider's `params`; a bad value is refused with Zod's message.
- Cycles cannot be made: every legal wire is in the stages' own DAG.

## How the chat and the hand edit a recipe

One vocabulary, `RecipeOp`, checked before anything is written, like `EditOp` (`src/core/edits.ts`):

| Op | Example | Means |
|---|---|---|
| `set` | "use 1 take" | one setting of one provider |
| `tool` | "voice it with Kokoro" | a node's provider chain |
| `off` / `on` | "turn on upscale" | route to `[none]`, or back to the chain it had |
| `wire` / `unwire` | "finish without the stills" | one input of one node |

- Three tools: `read_node_log` (above), `read_recipe` (nodes, wires, tools on offer, settings) and `edit_recipe` (one to three ops, all checked before any is kept, typed refusals a model can retry from). A host agent can call them today; they are not offered to the local brain until a pack and an eval ask for them. A film made in a thread whose recipe was chosen or changed runs that recipe.
- The hand calls the same code over HTTP. A drag or a form field is an op.
- **Where ops live**: in the thread, as messages (`kind: "recipe"`, the ops, who made them). The thread's working recipe is its base recipe with those ops folded in order. No new table. So a hand edit appears in the chat as a line ("you set takes to 1") and a chat edit redraws the graph, from one source. Ceiling: a recipe can only be edited inside a thread; give ops their own table when that hurts.
- Plain phrases ("use 1 take", "turn on upscale", "use kokoro for the voice", "save this as one-take", "use the one-take recipe") are matched without a model in `src/shared/recipe-intent.ts`, read against the thread's graph, before anything else the chat understands.

## Before a run

An estimate is shown, in minutes and Colab units (1.32 an hour on a T4, `docs/08-running.md`): beside the graph for a minute of film, and in the chat for the film asked for. One tool costs units today, `sdcpp/minimax-h3`, so `src/shared/estimate.ts` reads its `takes` and `quality` and the times measured for it (`painted-intent.ts`); the figure moves onto the provider when a second paid tool is routed. Above 3 units the chat answers with the cost and a button, and runs only on the yes. Units already painted and kept in the cache are not subtracted.

## UI

Owner, 2026-12-27, after seeing the first graph: "make it simple", and closed until asked for.

```
+----------+----------------------------+---------------------+
| threads  | chat            [Workflow] | Workflow          x |
|          |                            |  [ Story    done  ] |
|          |                            |         |           |
|          |                            |  [ Shots    done  ] |
|          |                            |         |           |
|          |  composer                  |  [ Video  painting ]|
+----------+----------------------------+---------------------+
```

- **Closed by default.** The start page is the chat alone. A `Workflow` button, top right, opens it as a side panel. It opens by itself once when a film starts running, can be closed any time, and remembers the last choice. "show the workflow" in the chat opens it. A narrow window shows it over the chat, as a tab.
- **A short straight line of steps** (`ui/src/lib/steps.ts`), only the ones this recipe uses, in a person's words: Story (`script`), Shots (`beats`), Voices (`tts`), Pictures (`image`), Video (`video`), Music, Finish (`finish`), Edit (`compose`), Final film (`render`). Helpers are folded into the step they serve and are never cards: `stt` and `lipsync` into Voices, `motion` and `judge` into Video, `upscale` into Finish, the footage readers into Edit.
- **A card** is an icon, the plain name, one line of status ("done · 12 s", "painting shot 2 of 4", "waiting") and a small look at what the step made. Colour is the status: grey waiting, blue running, green done, red failed, and a failed card carries the chat's one-line reason.
- **A click opens a step**: its tool and settings in plain words ("Video: MiniMax H3 · 1 take · preview size") with the form to change them, and **what it made**: the script to read, pictures, clips and sound to play, with its status, time and units (`GET /api/runs/:id/trace?stage=`, from the manifest).
- **"show all steps"** is the whole graph in React Flow, every node and wire, where a wire is drawn or cut and a step that is off is found.
- **No log on the page** (owner, 2026-12-27, correcting decision 6): the owner does not read logs. A node's notes, errors and model calls go to the chat through the `read_node_log` tool. When a film fails, the chat reads them itself: the run's card says in one plain line what went wrong and offers the fix as a button, which is a `RecipeOp` like any other ("fix it" typed does the same). `src/shared/diagnose.ts` is a table of the failures this studio has had, with no model, because a render holds the memory one would need; an error it does not know is said as its own first line, and a director given `read_node_log` replaces that last rule.

## The command line

The workflow is fully usable from `avs` (owner, 2026-12-27), so an agent can debug it without the page. No second path: the same ops, checks, estimate and diagnosis.

`avs recipe list` · `show <id> [--json]` · `check <id>` (the before-run check, node by node) · `edit <id> [--as <name>] <op> ...` · `estimate <id> [--minutes n]` · `run <id> <fixture>` · `avs graph --run <runId> [--json]` (each node's status, time, units and outputs, and the failing node's reason and fix).

## Milestones

1. **1 The workflow beside the chat (built).** The simple line of steps and the whole graph, lit by the run; a step's outputs on a click; settings by hand and by chat through `RecipeOp`; wires; recipes saved to `recipes/` and run; the Colab estimate and asking above 3 units; the chat's plain line and fix for a failed film; the `avs recipe` and `avs graph` commands.
2. **2 A ComfyUI workflow is a node (built, owner's ask).** See below.
3. **3 Free graphs (next, owner's ask):** the `nodes:` map, so a recipe can hold two nodes of one kind and add or remove any node; its own ADR.
4. **Later, each its own change:** joining reels and joining a film project as new stage kinds.

Every milestone: test first, mock profiles only, `bun run check` green, committed on `workflow-graph`, not merged.

## A ComfyUI workflow is a node (milestone 2)

A proven ComfyUI workflow (Mickmumpitz H3R-*, the official templates) runs as it is on a step of our graph. Nothing is written into it by hand.

- **Drop it in.** `POST /api/workflows`, or the file field on the step, keeps the JSON exactly as it came in `workflows/comfy/imported/`. Both of ComfyUI's formats are taken.
- **Its slots are found** (`src/shared/comfy-import.ts`), offline, from the nodes its author titled: a `LoadImage`, `LoadVideo` or `LoadAudio` is a picture, clip or sound going in; a `Primitive*` node is a setting (prompt parts, seed, length, a switch) named by its title, so "THIS SHOT" is `this_shot`; a `SaveVideo`, `SaveImage` or `SaveAudio` is what comes out. Muted and bypassed nodes, and nodes inside a subgraph, are not slots.
- **They show as the step's settings**, under the `workflow` setting, and are set by the same `set` op as any other (`slots.seed`), by hand, by chat or by `avs recipe edit`.
- **Typed by what goes in and out.** The Video step gives pictures and a prompt and needs a clip back; the Finish step gives a clip and needs a clip back. A workflow of the wrong type is refused when it is set, in words ("this workflow makes a picture, and this step needs one that makes a clip"), like any other wrong setting.
- **It runs through the runner we have** (`runWorkflow`, so `scripts/comfy/run.ts`, `comfy/workflow` and `comfy/finish`), on the Colab ComfyUI or wherever `AVS_COMFY_URL` points (ADR 0041). A shot's own things are matched to the slots by type: the clip, the pictures in order, the prompt, the seed. A workflow written for the studio, with `{{slots}}`, runs as it always did.
- **UI format is converted when it runs** (`src/shared/comfy-ui-to-api.ts`), after the method of `agent/h3i_to_api.py` (MIT), with the server's own node list (`/object_info`), which names the widget values a saved file keeps as a bare list.

Limits, said plainly:
- **Flat UI workflows only.** One with subgraphs or Set/Get nodes is refused with the way round: export the API format from ComfyUI and drop that in. `H3R-UPSCALE` as downloaded is such a file: its slots are found and shown, but it runs from its API export.
- **Two steps take a workflow today**, Video and Finish, because a node is still a stage kind. A workflow as a free node anywhere in the graph, and two of them in one recipe, is milestone 3.
- **Tested offline only**, against Mickmumpitz Studio's `post_api.json`, `video_1char_api.json` and the `H3R-UPSCALE` file (`test/fixtures/comfy/`, MIT) and a fake ComfyUI server. No Colab run has been made with a dropped-in workflow.
- The prompt slot is found by name (`prompt`, `this_shot`); a workflow that calls it something else gets its prompt by setting that slot.

## Consequence

- `Profile` gains `wires`; `Stage` gains `optional` (declared so far on `compose`, `video` and `judge`, from what the profiles already leave off; `test/core/recipe.test.ts` holds every profile to it). `RecipeOp` and the graph's shapes are claimed in `docs/SCHEMAS.md`.
- `ui/` gains one dependency, `@xyflow/react` (MIT).
- No stage or provider learns about recipes. A recipe that the stages cannot run is refused before the run, never repaired during it.
- Free rewiring between arbitrary nodes is not offered, because a stage reads named inputs. That is the price of not writing a second engine.
