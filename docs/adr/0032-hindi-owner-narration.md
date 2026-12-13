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
