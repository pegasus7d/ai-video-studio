# 0044 Characters talk, and the voice heard is the one H3 makes

Status: accepted (owner, 2026-12-27). Adds to ADR 0043; a narrated series film is as it was.

Decision: a film can have characters who talk to each other. The brain writes scenes of shots (`ollama/h3-dialogue`), one character and at most one line in each, cut from speaker to speaker. Kokoro records each line in its character's own voice, from the series bible. H3 paints the shot from the speaker's picture, the scene's place and that recording, and the clip is cut to where the line is heard. `profiles/dialogue-3d.yaml` is the profile.

## Why

- **One speaker a shot.** H3 gets one recording, and with one the mouth followed the sound to the frame (r 0.68, 0 frames off, `docs/experiments.md`). Two people talking in one shot was never tried.
- **The recording is not laid over the clip.** H3 does not play it back: it says the line again, at its own pace (waveforms match at r 0.12). Its mouth fits its own sound, so that is what is heard, at full loudness. The recording gives the voice, and its word times, stretched over the line as H3 said it, give the captions.
- **Cut to the line.** H3 was asked to speak at 1.5 s and spoke at about 3 s, twice. So a shot is painted 3.3 s longer than its line, and cut to 0.3 s before and after what is heard. Detection is by loudness: in both measured clips speech stood 50 dB over the room.
- **Eyes meet by rule.** Code, not the brain, has the first speaker of a scene look right and the other left. The other is never named in a shot they are not in: H3 does not know a name it was given no picture for.

## Known limits

- H3 only imitates the voice. How alike a character sounds from shot to shot has to be heard.
- Nothing checks the words that H3 says. A take in which nobody is heard is refused; a wrong word is not.
- A pause of over 0.9 s inside a line cuts the line in two, and a loud noise next to it is kept.
- H3 can say a line twice in one shot (Juno did, both times with her lips); the louder one is kept.
- English only. A line is at most 20 words.
- No wide shot with both, no judging of two takes, no music yet: later steps.
- Both play-park pictures we have show the two children. H3 is told to ignore them, and in one of three reel clips it did not. An empty hall would be better.
