# 0049 A recipe can name its nodes

Status: accepted (owner, 2026-12-27). Extends ADR 0045; supersedes its "one node per stage kind" and its last consequence ("free rewiring is not offered").

Decision: a recipe gains an optional `nodes:` map of **added** nodes. A node is still a stage kind with a tool and settings; what changes is that a recipe can hold more than one of a kind, wires run between node ids, and the run is keyed by node id. The engine stays `runPipeline`. A recipe without `nodes:` is read exactly as before.

## The file

```yaml
route: { video: [sdcpp/minimax-h3], finish: [comfy/finish], ... }   # one node a kind, id = kind, as today
nodes:                                   # only the nodes added on top
  finish-2: { kind: finish, tools: [comfy/finish], settings: { upscale: workflows/comfy/imported/h3r.json } }
wires:
  finish-2: [beats, image, finish]       # node ids now, not kinds
  compose:  [..., finish-2]
```

- `nodes.<id>.settings` are that node's own; they sit over the tool's `providers:` block, so two nodes can use one tool with different settings.
- The 19 profiles are untouched and no loader is added: `nodesOf(profile)` gives the kind-named nodes from `route` plus `nodes:`.

## Wires and types

- A wire `A -> B` is legal when `kind(A)` is one of B's `upstream` (as today), **or** when A is a *pass* and B takes what A passes on.
- A **pass** takes one medium and gives the same one back: Finish (clip), Upscale (picture), and a dropped-in workflow whose slots say clip→clip, picture→picture or sound→sound. A small table in `src/core/medium.ts` says which kind makes which medium (`video`, `finish`: clip; `image`, `upscale`: picture; `tts`, `music`: sound) and which field holds the file.
- When a pass feeds a node that asked for the thing it repainted, the engine hands that node the **original artifact with the new file in it** (same shot number). So no stage learns about nodes, and "same length, same sound" (ADR 0042) is kept by construction.
- One wire for each input. The `wire` op puts the new wire in place of the old one; a file written by hand with two is refused: "compose takes one finish; it has finish-2 and finish".
- A second node of a kind that is not a pass (another Pictures, another Video) stands beside the first with the same inputs. Nothing reads it until a wire says so.
- Cycles can now be made, so the check refuses them, by node, in words.

## The run

`runPipeline` walks nodes in wire order instead of stages. `produced`, events, `stage_runs.stage` and `run_artifacts.stage` carry the node id (for a kind-named node that is the same string as today, so no migration). `artifacts.stage` stays the kind, so the cache is shared between nodes. An added node's units are named after it (`finish-2-0`), so two nodes of a kind never write one file.

## Ops (hand, chat, CLI: one code path, as before)

| Op | Means |
|---|---|
| `add-node { kind, after, id?, like? }` | put a node after `after`; whoever read `after` and fits now reads the new node. `like` copies a node's tool and settings (duplicate). |
| `remove-node { node }` | take it out and join its readers back to what it read. A kind-named node is switched off instead, with the same check as `off`. |
| `rename { node, to }` | what its card says (`nodes.<id>.name`). The id stays: units and files are named by it, and a new id would paint them again. |

`tool`, `off`, `on` take a node id; `set` takes `node` for an added node's own setting. `on`, and a new node of a kind that is off, never pick a mock tool by themselves. Chat phrases without a model: "add a second video step that uses the upscale workflow", "add another finish step", "remove the second finish step", "rename finish 2 to big".

## A ComfyUI workflow anywhere

- Dropped on a "+", its slots decide what it is: **pictures→clip** is a Video node (`comfy/workflow`); **clip→clip, picture→picture, sound→sound** is a node of one new kind, `workflow` (`bun run gen:stage`, one provider `comfy/pass`), which is a pass.
- If its type does not fit between the two cards, it is refused in words: "this workflow needs a clip, and Pictures gives pictures".
- Not built: a workflow that changes medium in a way no stage reads (clip→sound, text→picture). Refused with that sentence.

## Panel

- Still closed by default, still a line of plain cards. Added nodes are cards ("Finish 2", or the workflow's name). A small "+" between cards: "another <step>" or "a ComfyUI workflow". An opened card has Duplicate, Remove, Rename.
- **Plain words for every setting**: `src/core/plain-settings.ts` (core, because the graph is built there), key → label and one line of help ("Quality (lower = sharper, bigger file)"). Sent with the graph; the real key shows only under "show details". A test walks every registered tool's settings and fails on one with no label.
- A failed added node is explained and fixed by the chat as any node is (`read_node_log`, `diagnose` take a node id).

## Milestones (each: test first, mock only, full check once, commit on `workflow-graph-m3`, screenshot)

1. Nodes in the file, the checks, the three ops, the engine keyed by node, `avs recipe edit add-node|remove-node|rename`; cards for added nodes; plain labels and "show details" (moved up by the owner, 2026-12-27). **Built.**
2. "+", Duplicate / Remove / Rename by hand; the chat phrases (`src/shared/node-intent.ts`); a failed added node said and fixed in the chat by its own name. **Built.**
3. The `workflow` kind and drop-in on a "+", with the refusals.

## Limits, said plainly

- A pass repaints one thing per shot. A node that merges two clips into one is not this.
- `avs redo` keeps taking a stage kind; redoing one added node by id is added only if it falls out of milestone 1.
- Two nodes of a kind never share an artifact, even with the same tool, settings and input: a unit's name is part of what the cache keys by.
- `mock/video` and `mock/finish` exist for this: a mock run with clips in it. A mock clip is a text file, so the panel shows no moving picture for it.
- The Colab estimate still counts one painter. Two paid Video nodes cost twice what it says.
