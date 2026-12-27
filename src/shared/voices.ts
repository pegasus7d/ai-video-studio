import { splitSentences } from "@shared/sentences.ts";

/**
 * Kokoro voice selection by language.
 *
 * The language is encoded in the voice NAME: the first letter is the language
 * ("a" American English, "b" British, "f" French, "j" Japanese, "z" Mandarin, "e"
 * Spanish, "h" Hindi, "i" Italian, "p" Portuguese) and the second the speaker's
 * gender. Setting a run to French while the voice stays af_heart gives French text
 * read by an American English voice — not a crash, just a bad video, so nothing
 * catches it except watching.
 */
const BY_LANGUAGE: Record<string, string> = {
  en: "af_heart",
  fr: "ff_siwis",
  ja: "jf_alpha",
  zh: "zf_xiaobei",
  es: "ef_dora",
  hi: "hf_alpha",
  it: "if_sara",
  pt: "pf_dora",
};

/** The established default, and the fallback for a language Kokoro cannot speak. */
const DEFAULT_VOICE = "af_heart";

/**
 * @param language ISO 639-1 from the run.
 * @param explicit A voice set in the provider's params; wins when non-empty.
 *
 * An unsupported language falls back rather than throwing: a usable video in the
 * wrong accent beats forty minutes of render time lost to an exception at the voice
 * lookup.
 */
export function voiceFor(language: string, explicit: string): string {
  if (explicit !== "") return explicit;
  return BY_LANGUAGE[language] ?? DEFAULT_VOICE;
}

/**
 * Kokoro's G2P language for a voice: the name's first letter ("hf_alpha" is Hindi). Without
 * it the sidecar defaulted to "a", and a Hindi voice read Devanagari by English rules.
 */
export function langCodeFor(voice: string): string {
  const code = voice[0] ?? "";
  return "abefhijpz".includes(code) && code !== "" ? code : "a";
}

/**
 * The text as Kokoro's G2P should get it. espeak truncates long non-English text
 * unless it is split on "\n", so those go one sentence per line; English is sent
 * exactly as it always was.
 */
export function ttsText(text: string, langCode: string): string {
  return langCode === "a" || langCode === "b" ? text : splitSentences(text).join("\n");
}

/** Maya 2's voices with an hour or more of Hindi in their training, as its card names them; Kayal, the twentieth, has none. */
const MAYA_HINDI = new Set(["Ahana", "Vaidehi", "Malini", "Charvi", "Jahnavi", "Anirban", "Nakul", "Vasant", "Siddhant", "Satvik",
  "Abhay", "Nivedita", "Ishwari", "Ritvik", "Vrinda", "Sreekar", "Shaunak", "Akshat", "Tanushree"]);
export const isMayaVoice = (voice: string): boolean => MAYA_HINDI.has(voice);

const KOKORO_LANGUAGE: Record<string, string> = { a: "en", b: "en", e: "es", f: "fr", h: "hi", i: "it", j: "ja", p: "pt", z: "zh" };
/** The language a voice speaks here, ISO 639-1; undefined for a name that is neither Kokoro's nor Maya's. */
export const languageOfVoice = (voice: string): string | undefined =>
  (isMayaVoice(voice) ? "hi" : /^[a-z][fm]_[a-z]+$/u.test(voice) ? KOKORO_LANGUAGE[voice[0]!] : undefined);

/** The languages this pipeline can actually speak, for a UI or `avs doctor`. */
export function spokenLanguages(): string[] {
  return Object.keys(BY_LANGUAGE);
}

/**
 * Languages the SCRIPT can be written in. Wider than the set Kokoro can speak: a local
 * LLM writes Bengali perfectly well, and Kokoro ships no Bengali voice. Keeping the two
 * lists separate is the point — conflating them would either refuse a legitimate script
 * or promise narration that cannot exist.
 */
const NAMES: Record<string, string> = {
  en: "English", fr: "French", ja: "Japanese", zh: "Mandarin Chinese",
  es: "Spanish", hi: "Hindi", it: "Italian", pt: "Portuguese", de: "German",
  bn: "Bengali", ta: "Tamil", te: "Telugu", mr: "Marathi", ur: "Urdu",
  ar: "Arabic", ru: "Russian", ko: "Korean", nl: "Dutch", pl: "Polish",
};

/** The ISO 639-1 code for a language's English name ("hindi" → "hi"), if it is one we know. */
export const languageNamed = (word: string): string | undefined =>
  Object.entries(NAMES).find(([, name]) => name.toLowerCase() === word.toLowerCase())?.[0];

/**
 * A warning when the run's language has no voice, or the empty string when it does.
 *
 * voiceFor falls back to English so a render completes rather than throwing at the
 * voice lookup. But a silent fallback gives Bengali text read in an American accent —
 * not a crash, just a ruined video discovered by watching all of it. The caller reports
 * this so the choice is visible in the trace and in the UI.
 */
export function voiceWarning(language: string, explicit: string): string {
  if (explicit !== "") return "";
  if (BY_LANGUAGE[language] !== undefined) return "";
  return `no Kokoro voice for "${language}" — narrating with ${DEFAULT_VOICE} ` +
    `(American English). Kokoro speaks: ${spokenLanguages().join(", ")}.`;
}

/**
 * The sentence appended to a script prompt so the model writes in the run's language.
 *
 * Named, not coded: "Write in fr" is not an instruction a model follows reliably,
 * while "Write entirely in French" is. English returns nothing — these models default
 * to English, and a redundant instruction is prompt budget spent for no behaviour.
 */
export function languageInstruction(language: string): string {
  if (language === "en") return "";
  const name = NAMES[language] ?? language;
  return `\n\nWrite entirely in ${name}. Every sentence, with no English anywhere.`;
}
