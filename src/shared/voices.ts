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

/** The languages this pipeline can actually speak, for a UI or `avs doctor`. */
export function spokenLanguages(): string[] {
  return Object.keys(BY_LANGUAGE);
}

const NAMES: Record<string, string> = {
  en: "English", fr: "French", ja: "Japanese", zh: "Mandarin Chinese",
  es: "Spanish", hi: "Hindi", it: "Italian", pt: "Portuguese", de: "German",
};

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
