Numbers for the words people use, and the defaults that make a film look generated.
Distilled from HyperFrames' measured motion reference (`skills/hyperframes/references/motion.md`,
Apache-2.0), rewritten short. A block's own motion already follows these; they decide
WHICH block, WHERE and FOR HOW LONG.

## Words to numbers

- "Hold it" / "let it read": a line holds 0.5 s plus 0.3 s a word. The last line of the
  film holds at least 2 s.
- "Quick": an entrance takes 0.3–0.6 s. An exit is about half its entrance.
- "Slow it down": 0.7 × the speed of that one move. Nothing else changes.
- "A title": 4–9 % of the frame height, one or two lines, then dead still until it leaves.
- "A list": items 40–80 ms apart reads as one gesture; 300–400 ms apart reads as points.
- "Busy": more than one block on screen at once. Overlays do not overlap each other.

## Which block

Ask `find_block` in plain words and use the id it returns. A model never writes a block.

- A person or a place the first time it is named: `blocks/lower-third`, over that shot.
- A chapter or the film's opening: `blocks/title-card`, its own 2–4 s.
- One figure that matters: `blocks/stat-counter`, starting on the word that says it.
- Words someone said or wrote: `blocks/quote`.
- Three to six reasons or steps: `blocks/list-reveal`.
- Two to eight quantities compared: `blocks/bar-chart`.
- A plan, a checklist or a comparison of a few named things: `blocks/table-card` — real
  `cells` when the script names them, placeholder rows when it only says there is a plan.
- One word naming a feeling, a category or a verdict: `blocks/pill-tag`, above the picture.
- The channel's name: `blocks/brand-plate`, a top corner, on a Short's first seconds or a
  section start. Leave `label` empty — it reads the brand kit.

`title` puts text on a shot and moves with it when the shot moves. `overlay` places a block
in film seconds and does not move. Prefer `title` when the words belong to one shot.

## Defaults that look generated — never propose these

- A block on every shot. One in four shots at most; the picture is the film.
- The same block twice in a row, or the same entrance for every element.
- Text that keeps moving after it lands: pulsing, floating, a slow creeping zoom.
- A block that starts before the word it illustrates is spoken.
- A block in the first half second, or over the film's last line.
