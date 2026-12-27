# 0053 A line has a feeling, and a character's voice is one that can show it

Status: accepted (owner, 2026-12-27). Extends ADR 0044 and 0051: where 0051 says no voice tool takes a mood, two now do. ADR 0032's default Hindi narrator is unchanged.

Decision: each line of a talking film can carry an `emotion`, an `intensity` (1 to 3) and a `sound` before the words. The brain writes them, the voice shows them, and H3 is told the face that goes with them. Two Mac voice tools take them, `mlx/libra` and `mlx/zonos3`, and a character gets one of their voices in the cast like any other.

- **The voices were picked by measurement, not by ear** (`~/Lab/refs/evidence/voice-emotion-2026-12-27/PICKS.md`): Betaal is Bob (Libra), Vikram is Arjun (ZONOS3), a scream is Ananya (ZONOS3). The owner can change any of them in the Cast.
- **A voice keeps the seed it was picked with**, on every line of every film, so another run's `--seed` does not change how a line is said.
- **A feeling is each tool's own control**, written in its provider: a style and tags, or one dial. Only one dial, because several at once took Vikram from 118 to 364 Hz.
- **Every take is heard by whisper.** One in which under 85 % of the letters are there is asked again, twice, and then the line fails. A laugh or a scream has no words to check.
- **A voice that shows no feeling says the line plainly.** Maya 2 and Kokoro are unchanged.

Limits: Hindi only. Libra has no angry style and no strengths. ZONOS3 hardly whispers and has no laugh, gasp or sigh of its own. The narrator's lines have no feeling yet.
