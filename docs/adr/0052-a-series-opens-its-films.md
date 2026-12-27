# 0052 A series opens its films: hook, intro, title card, story

Status: accepted (owner, 2026-12-27). Extends ADR 0043; supersedes none.

Decision: an intro is the same for every episode, so it belongs to the series and is made once, outside any run. A film of that series is joined **hook → intro → episode title card → story** by the renderer, with no step for a person.

- **The intro is a file.** `intro: intro.mp4` in `series/<id>/series.yaml` names a clip beside the bible. No stage makes it, so a run or a redo cannot make it again: they join the one that is there. It is left out of the bible's hash, line and bytes, so a new intro repaints no shot.
- **The film's own folder gives the rest.** `hook.txt` holds how many seconds of the story come before the intro (none: the film starts with the intro), and `title-card.mp4` is this episode's card. Both are optional. The hook is not marked inside `script.txt`, because the whole of that file is given to the brain as the story.
- **Joined at the end of render.** The render stage puts `opening` (the clips, kept by content, and the hook's length) in the renderer's input, so a changed clip or hook is a new film and nothing else moves. `browser/hyperframes` and `ffmpeg/kenburns` both call `addOpening` (`src/shared/opening.ts`) on the story they drew: one ffmpeg pass that cuts the story at the hook and fits each clip to the film's size and rate. `mock/render` does not join.
- **The intro is made by a tool, not by the app.** `scripts/intro/` draws an intro or a title card frame by frame from one HTML page: logo, banner, the two lines of text, backgrounds (pictures, or clips painted elsewhere) and music are its inputs. Text and logos are drawn, never painted by a video model, which garbles them.
- **A title card can be spoken.** `card --line said.wav` makes the card as long as the recording and half a second more, shows the title when the name is said, and lays the line at -16 LUFS over a soft bed of the theme. The recording is given to the tool; it does not make one.

Limits: the Timeline does not know the opening, so times in the chat, the captions file and an edit are the story's, and are later in the film by the intro and the card when they come after the hook. The story is encoded a second time by the join. A clip of another shape (a 16:9 intro in a vertical film) is shown whole with black at its sides. The hook is cut at the second it names, not at the nearest shot. A spoken card finds the name by the line's longest pause, a guess that `--name-at` overrides.
