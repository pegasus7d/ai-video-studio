/**
 * Guards on what a speech-to-text model hands back.
 *
 * whisper-small is multilingual and detects the language PER CLIP, so a short or
 * unclear one gets a guess. A run of English narration came back with
 * "more隐蔽的威胁，在故事中逐步显现。" and it was burned into the captions before anyone
 * saw it. Pinning the language is the fix; this is the check that the fix held.
 */

/** Scripts that mean the transcriber changed language mid-run. */
const FOREIGN_SCRIPT =
  /[぀-ヿ㐀-䶿一-鿿가-힯Ѐ-ӿ֐-׿؀-ۿ฀-๿]/u;

/**
 * Does this caption contain a script English narration would not?
 *
 * Deliberately NOT "contains non-ASCII": "café", "naïve", curly quotes and em dashes
 * are all ordinary in English narration, and rejecting them would turn a real fix into
 * a new bug. Only whole other writing systems count — CJK, Hangul, Cyrillic, Hebrew,
 * Arabic, Thai.
 */
export function looksTransliterated(text: string): boolean {
  return FOREIGN_SCRIPT.test(text);
}
