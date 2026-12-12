# `react` — effects that react (plan 07 §3.2, slice S13)

Five clips, each a clip of the `track` corpus (`evals/track/cases.json`, by id; the
files and their licences live there). A case may carry `reachMs`: the moment, in clip
milliseconds, a person labelled as the arm's reach. **No case is labelled yet** — the
five here are the track corpus's clips with hands in them, and the owner's clips
(plan 07 §10 Q2) are the ones meant to be labelled; until then the run reports what it
can without a label.

Scored by `scripts/experiments/react-score.ts` (tested without a model in
`test/scripts/react-score.test.ts`): `star-particles` with its defaults is placed where
`read_tracks` finds a reach, baked from the clip's own `mediapipe/tasks` tracks exactly
as the page bakes it, and

- **fires**: the first frame a star is pushed; against a label, the error in frames
  (gate ±3, on 5/5);
- **left**: of the stars inside the reach radius at that frame, the share outside it
  ten frames later (gate 100 %).

The third gate — a re-style is a cache hit on every analysis artifact — is a property of
the stage keys, not of a clip: `test/stages/compose-effects-run.test.ts` checks it on a
real pipeline run with the `mock-track` analysis providers.

    bun run scripts/experiments/react.ts [--reuse]

`--reuse` reads the tracks `scripts/experiments/track.ts` left in `evals/track/out/`
instead of running MediaPipe again. Writes `evals/react/latest.json`.
