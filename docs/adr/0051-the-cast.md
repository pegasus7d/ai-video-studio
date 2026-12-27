# 0051 The cast: a voice per character, set once in the series bible

Status: accepted (owner, 2026-12-27). Extends ADR 0043, 0044 and 0045; supersedes none.

Decision: who speaks as whom is part of the series, not of a film. Each character in `series/<id>/series.yaml`, and an optional `narrator`, has a `voice` and a `voiceStyle`. The Cast panel, the chat and `avs cast` change it through one function (`setCast`), and every new film reads it from there.

- **The voice's name says its tool.** `Vasant` is Maya 2's and `af_bella` is Kokoro's, so the tool is not written beside it, where the two could disagree. `src/shared/voice-list.ts` is the list; a name that is not in it is refused in words.
- **A style is something you can hear.** Neither tool takes a mood. A style is therefore a change to the recording, made with ffmpeg after it is spoken: `deep`, `high`, `eerie` (a little lower and slower, with an echo), `slow`, `fast`, and `very` of each. Any other words are kept as a note and change nothing, and the chat says so rather than pretending ("angrier" is refused with what it can do). A tool that takes a direction can replace `src/shared/voice-style.ts` later.
- **Before a run**: every speaking character needs a voice in the film's language, and no two may have the same one. The chat asks this of the whole cast before it starts a film; the planner asks it again of whoever the script made speak, before anything is painted. The narrator may share a voice. If Maya cannot run and Kokoro's stand-in would give two characters one voice, their lines fail instead.
- **After a run**: a line's artifact records the voice it was spoken in, and `avs cast check --run <id>` holds each against the cast. It reads the manifest and not the log, so reused lines are checked too; a line made before this has no record and is not passed.
- **A sample** is a short line through the same tool and the same change of sound as a film's, made once on the Mac and kept in `artifacts/cast/`. None is made while a film is: there is no memory for both.

Limits: a character's pictures attached to a chat message have no voice yet (ADR 0044). A name that is in two series is the first one's when the chat is asked.
