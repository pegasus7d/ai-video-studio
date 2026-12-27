# 0046 Joined clips overlap under a transition, and a sound may lead its picture

Status: accepted (2026-12-27; the owner asked for both, items 1 and 3 of the editors research). Changes one rule of ADR 0017, that shots on the base track never overlap, and one of S7, that a clip's sound sits exactly under it.

Decision:

- Two shots may share the length of the transition between them, and nothing else. In a footage film they do: both clips play through a crossfade, and the film is shorter by it. A still film's shots still abut, and the outgoing still is held.
- The sound fades over the same frames, on equal-power curves. A plain cut fades for 10 ms, which only takes off the click; two pieces of one clip that meet where they were split do not fade.
- A clip's sound may start up to 1 s before its picture, or run up to 1 s after it (`lead`). It may never slide against it: `startMs - inMs` is the same for both, or the parse refuses the film.

## Why

- **Overlap, not spare frames.** Shotcut and Kdenlive use the frames trimmed off a clip when it has them. Those are frames somebody took out, "um" and all, and an H3 clip mostly has none. One rule means a trim always keeps its word; the price is a film that is shorter by the fade, and the card says so.
- **Kept in where the shots start, not in how long they are.** Shortening the outgoing clip would have made every fade a change to a clip nobody named, which the preserve-set gate refuses, and moving clips about would have eaten a little more each time.
- **`lead` counts from the voice.** H3 leaves a wait before a line, so starting its sound 250 ms early would play 250 ms of room. The picture is moved to start that long after the first word instead.
- **Refused over speech.** Two voices at once is never what was meant.

## Known limits

- A fade is never longer than half of either clip; a clip trimmed short makes its fade shorter without asking.
- `lead` knows who is speaking from the transcript. A voice the transcript missed can be talked over.
- The cutter is not taught `lead`: a sentence reaches it only through the phrases `clip-intent.ts` reads.
- An overlay that starts in the half second two clips share belongs to the later one.
