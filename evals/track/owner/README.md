# The owner's ten clips — awaited

Plan 07 §10 Q2 is open. When it is answered yes, each slot in `../cases.json` named
`owner-01` … `owner-10` takes one phone clip of 5–10 s, shot to break the condition its
`breaks` names (a fist, a hand behind the body, fast motion, a held object, low light,
a second person, a pan, hand shake, a walk with parallax, a locked-off shot).

For each:

1. Save the clip here as `NN.mov` (or change `clip` to its real name). Over 5 MB, keep
   it out of git (`*.mov` is not ignored, so add it to `.git/info/exclude`) — the sha256
   is what makes a missing or swapped file fail loudly.
2. In `cases.json`: delete `"awaiting": "owner"`, add `"sha256"` (`shasum -a 256 NN.mov`)
   and a `"source"` (`url: "owner"`, the licence you choose, `author`, `changes: "none"`).
3. Label it with `../label.html`: wrist + index fingertip on 20 frames, a mask on 5,
   cuts if any. Paste the JSON as the case's `"labels"`.
4. `track.ts` (script removed 2026-12-26, see git history) and record the row in `docs/experiments.md`.
