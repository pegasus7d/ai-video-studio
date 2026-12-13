# 0032 Hindi reels speak the owner's own narration; qwen only pictures it

Status: accepted (owner brief 2026-12-13, `~/Lab/refs/briefs/build-hindi.md`; evidence `~/Lab/refs/evidence/hindi/`).

Decision:
- **The owner writes Hindi, the app speaks, captions and pictures it.** A narration carried by the chat message — quoted after `narration`/`script`/`voice-over`, or a Devanagari tail holding a sentence end — is written into the run's fixture as `narration.txt`, one sentence per line. When that file exists the CLI routes `script` to the `fixture` provider (`file: narration.txt`, 1.1.0), so no model writes or rewrites a word of it. Works for English too.
- **qwen still writes the pictures, in English.** The beats stage is unchanged: one beat per sentence (the danda `।`/`॥` now ends a sentence, so ADR 0031's 1:1 pairing holds), one English image prompt per line. A prompt with a letter outside the Latin script is rejected and asked again ("not in English"); FLUX reads English.
- **The language is per run, said in the sentence.** "make a hindi reel about …" or "हिंदी" before the topic sets `language: hi`; so does a Devanagari narration with no language word. It travels tool → spawn → `avs run --language hi`, which overrides the profile's. A language named after "about" is the subject, not the run's language.
- **Kokoro is told the language**: the job carries `langCode`, the voice name's first letter (`hf_alpha` → `h`); non-English text goes one sentence per line (espeak truncates long text otherwise). `mlx/kokoro` 1.1.0.
- **Captions say the owner's words** at whisper's times on a non-English run: same word count, whisper's spelling is replaced; otherwise the script's words share whisper's span by length. English keeps whisper's words.
- **Devanagari is drawn in the vendored Noto Sans Devanagari** (Fontsource 5.3.2, OFL-1.1, 400/700/800). Chrome: an `@font-face` with the Devanagari `unicode-range`, second in every brand stack, so English is unchanged. libass: a Devanagari word names it with `\fn`, sized and placed by Noto's own win cell. Layout measures a character the caption face lacks with Noto's advances.

Why:
- qwen 7B writes poor Hindi (tested: invented words, 2 sentences for 60 asked). The owner's narration is the only Hindi worth speaking; the model's job shrinks to what it does well, English picture descriptions.
- `mlx_tts.py` defaulted `langCode` to `a`, so `hf_alpha` read Devanagari by English rules — the voice was right and the pronunciation wrong.
- whisper-small spells Hindi loosely; a caption must say what the owner wrote.
- The kits' faces are latin subsets. Without a named face Chrome and libass each pick a different system face (measured: libass's fallback is visibly heavier than Noto), so the two renderers would not agree.
- Rejected: routing through qwen with "keep this verbatim" (a 7B rewrites anyway); a separate Hindi profile (the language belongs to the run, not to a profile); one font file covering both scripts (no OFL face draws Poppins' latin).

Consequence:
- `fixture` 1.1.0, `mlx/kokoro` 1.1.0, `ollama/qwen-beats` 1.8.0, `ffmpeg/kenburns` 1.8.0, `browser/hyperframes` 2.10.0. English output is byte-identical; only the hashes move.
- Not done, by design or for later: Hindi filler words for `cut_words` (the table is English); `looksTransliterated` (`captions.ts`) is not on the run path and still only knows English; a Hindi word's width is its advances summed, so conjunct-heavy words get slightly wide gaps — shape with HarfBuzz if that shows.
- A whole message in Hindi ("हिंदी में रील बनाओ") is not routed: the generate patterns are English sentences with a Hindi narration inside.

## Addendum 2026-12-13 — the Hindi voice is Maya 2 Native, Ritvik (owner's choice)

Owner brief addendum in `~/Lab/refs/briefs/build-hindi.md`; research `~/Lab/refs/research/hindi-voice.md`;
A/B `~/Lab/refs/evidence/hindi-voice/` (same 9 lines, whisper-large-v3-turbo round trip): Kokoro `hf_alpha`
CER 3.2 %, Maya 2 Ishwari 17.7 % (dropped its last line), **Maya 2 Ritvik 0.0 %** at ~11.8 s per 10 s of audio.

Decision:
- `mlx/maya2` (Maya 2 Native, Apache-2.0; voice a param, default `Ritvik`; `languages: [hi]`) is first in every
  profile that routed `mlx/kokoro` first. A run in any other language is passed on to Kokoro, unspoken, with one
  note for the stage (the pipeline now notes a pass-on once per reason, not once per unit): English is byte-identical.
- Lines go three to a call, the danda kept; a last group under 6 words joins the one before (short prompts are
  Maya's weak spot). The sidecar returns what whisper-large-v3-turbo heard — with no prompt, so a dropped line is
  heard as dropped. A group heard under 85 % of its letters is asked once more with another seed (a second spawn:
  rare, and it costs a model load); the better take is kept and a still-short one is noted.
- The group's audio is cut into one clip per shot at the widest pause within two words of each line's share of the
  letters. The stt stage then times captions on each clip as before.
- Mimi codec (`kyutai/moshiko-pytorch-bf16`) is CC-BY-4.0: credited in `sidecars/NOTICE.md`.
- Animal stories get no people (run_mxloujc0 drew a man and a human face among the ants): a topic naming an animal
  and no person swaps the no-faces rule for a no-people rule, ends every image prompt with ", no people", and asks
  again for a description naming a person, hand or face. `ollama/qwen-beats` 1.9.0.

Consequence:
- ~12x Kokoro's synthesis time and a 5 GB model (+0.7 GB codec, +1.6 GB whisper turbo; ramGB 7.5, heavy).
- `avs doctor` checks the three repos for every profile that routes Maya first, Hindi or not.
- Changing one line re-speaks only that line's shot, alone, not its old group: a lone short line is less stable.
