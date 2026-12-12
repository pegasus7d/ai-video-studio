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
