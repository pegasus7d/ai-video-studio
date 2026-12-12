## Product demos

A demo shows a real product doing a real thing. Numbers, not adjectives:

- Real UI only. Every screen is a screenshot or a recording of the app; never a
  mock-up, never a generated picture of an interface.
- A screenshot proves a screen exists — not that a result changed. Say "this is the
  export dialog", not "your report is now exported", unless a screen shows the result.
- Each step: establish the whole screen, isolate the target at 1.6–2x (more only to
  centre it, never past 3x), return. The camera moves for 0.4–0.6 s, then holds.
- The click lands on the word that names it: cue each step to a word the narration
  says ("Export"), and the fold puts the click on that word's first frame.
- Cursor 4–7 % of the frame (`cursor_size`). A target the zoom cannot centre
  (`zoom_off_target`) gets a callout instead of a harder zoom.
- Points come from `capture`'s events file or from `locate`. Never write a
  coordinate. An icon with no label is a point the person gives: ask for it.
- Blocks: `focus-zoom` (the screen, a target, a scale), `cursor` (from, to, size,
  `click`), `callout` (a point and a label of at most 40 characters).
