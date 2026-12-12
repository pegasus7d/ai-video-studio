/**
 * A block's sync point, resolved to the narration (plan 07 §4.2): "click on Export"
 * means the click lands on the start of the word "Export" as `stt` timed it, so the
 * picture acts on the word that names it.
 *
 * Words are compared lower-cased with punctuation stripped, a cue may be several
 * words ("File menu"), and `fromMs` skips words already used, so a second "Export"
 * is a second click. A cue nobody says is `undefined`: the caller refuses it rather
 * than placing the click somewhere plausible.
 */
export interface TimedWord { readonly word: string; readonly startMs: number; readonly endMs: number }

const norm = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function wordStart(words: ReadonlyArray<TimedWord>, cue: string, fromMs = 0): number | undefined {
  const want = cue.split(/\s+/u).map(norm).filter((w) => w.length > 0);
  if (want.length === 0) return undefined;
  const said = words.map((w) => norm(w.word));
  for (let i = 0; i + want.length <= words.length; i++) {
    if ((words[i] as TimedWord).startMs < fromMs) continue;
    if (want.every((w, j) => said[i + j] === w)) return (words[i] as TimedWord).startMs;
  }
  return undefined;
}
