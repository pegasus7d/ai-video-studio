# 0055 Sound effects: real recordings first, a Mac model for the rest, and nothing made twice

Status: accepted (owner, 2026-12-28).

Decision: a film can have sound effects. Its folder says which ones and where (`sounds.yaml`); a new `sfx` stage gets each sound, from a library of real recordings or, when the library does not have it, from Stable Audio 3 on the Mac; `compose` lays them under the voices.

- **Recordings first.** The library is `sounds/`: six recordings from Freesound, each with its author, page and licence in `library.yaml`. Only CC0 gets in, which the schema enforces: it is free on a monetised channel and owes no credit. They were picked by measurement over two models' takes of the same six sounds, not by ear.
- **Stable Audio 3 medium for what is missing.** A cue says `make:` and what it sounds like. It is a different word from `sound:` on purpose: a mistyped name is refused, not made up.
- **Every take is measured** (`src/shared/sound-check.ts`): not empty, not distorted, something stands out, a loop does not stop early, and it is heard as often as `hits` says. A bad take is made again with another seed, three in all; then the film ships without that sound, and says so.
- **Made once.** A sound that passes is kept in `sounds/made/`, outside every run and film, under a key of its words and settings alone. `take: 2` asks for another one.
- **Where a sound goes is not part of making it.** The stage's input is the sound; its shot, second and loudness are read again by `compose`. Moving one makes nothing again.
- **Under the voices.** Each file's loudness is measured and it is laid at -26 LUFS when heard once and -36 when it loops, beside a voice of about -24, and steps back with the music while somebody speaks.

Dropped: MOSS-SoundEffect v2 (Apache-2.0): 7 minutes a sound on a Colab T4, against 13 to 16 seconds. H3's own sound was almost silent in the one night-forest shot that asked for ambience.

Limits: Stable Audio's weights are under the Stability AI Community License: register with Stability before selling what they make, and it ends at $1M of yearly revenue. The event count is exact only up to three. A film with sounds needs `browser/hyperframes`, because `ffmpeg/kenburns` cannot trim or fade a track. The chat cannot place a sound yet, and a film of supplied clips has none.
