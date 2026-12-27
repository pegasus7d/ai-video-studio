---
name: avs-chat-debug
description: When the owner pastes an ai-video-studio chat link (127.0.0.1:4321/#/t/thr_…) or a bare thr_ id, debug that chat — every turn, every run it started, and what went wrong.
---

# avs chat debugger

When the owner pastes an ai-video-studio chat link (`http://127.0.0.1:4321/#/t/thr_…`) or a
`thr_…` id:

1. From the repo root (where `artifacts/manifest.db` and `runs/` live), run
   `bun run src/cli/index.ts chat <link>` (or `avs chat <link>` after `bun link`) — read-only. Add `--json` for the same facts as JSON
   (also served at `GET /api/threads/<id>/debug`).
2. Read the **problems** section first: refused turns, failed/interrupted runs, stage errors,
   attachments a message names that are not uploads of that thread (404 thumbnails),
   missing output files.
3. Then the logs it points at: `avs timeline --run <runId>` (add `--failed`) and
   `runs/<runId>/run.log`; `avs trace --run <runId> --unit <id>` for one unit.
4. Diagnose before changing code. Never start a render to reproduce without checking that
   none is running (see CLAUDE.md).

## The workflow (recipe) of a chat or a run

A film is made by a recipe: a profile with wires (ADR 0045). When a run failed, or a chat changed
its recipe, read it from the CLI. These are the same ops and checks the chat and the page use.

- `avs graph --run <runId>` (add `--json`): each node's status, time, units and output files, the
  node the run failed at, the one plain line the chat says about it, the fix it offers as a
  ready `avs recipe edit` line, and the raw error. Start here for a failed run.
- `avs recipe show <id>` (add `--json`): nodes, tools, settings and wires. A run's own recipe is
  its `profileId`; a chat that changed its recipe runs a copy named `.work/<hash>`.
- `avs recipe check <id>`: the before-run check, node by node (a needed input that is off, a tool
  of the wrong stage, a setting the tool refuses). Exit 1 names the node.
- `avs recipe edit <id> [--as <name>] <op> ...`: `set <tool> <key>=<value>`, `tool <node> <a,b>`,
  `off|on <node>`, `wire|unwire <from> <to>`. A profile is never written: give `--as`.
- `avs recipe estimate <id> --minutes <n>`: Colab units before a run. `avs recipe list`.
- `avs recipe run <id> <fixture-dir>`: `avs run` with that recipe. Check no render is going first,
  and use a mock recipe to reproduce.
