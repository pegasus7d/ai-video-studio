/**
 * The voices a cast can be made of, in a person's words (ADR 0051). Maya 2's are the 19 with an hour or more of Hindi
 * in their training, described as its card does (Kayal, the twentieth, has none); Kokoro's are its English and Hindi ones.
 */
export interface VoiceInfo { readonly id: string; readonly name: string; readonly says: string; readonly language: "en" | "hi"; readonly engine: "maya2" | "kokoro" }

const MAYA: ReadonlyArray<readonly [string, string]> = [
  ["Ritvik", "man, chatty"], ["Vasant", "mature man, steady"], ["Anirban", "man, steady"], ["Siddhant", "man, clear"], ["Abhay", "man, chatty"],
  ["Akshat", "man, chatty"], ["Sreekar", "man, chatty"], ["Nakul", "young man, bright"], ["Satvik", "young man, warm"], ["Shaunak", "young man, chatty"],
  ["Malini", "mature woman, steady"], ["Vaidehi", "woman, calm and gentle"], ["Jahnavi", "woman, warm and friendly"], ["Ishwari", "woman, chatty"],
  ["Nivedita", "woman, chatty"], ["Tanushree", "woman, chatty"], ["Vrinda", "young woman, chatty"], ["Ahana", "young woman, bright"], ["Charvi", "young woman, lively"],
];
const KOKORO = `af_alloy af_aoede af_bella af_heart af_jessica af_kore af_nicole af_nova af_river af_sarah af_sky am_adam am_echo am_eric am_fenrir
  am_liam am_michael am_onyx am_puck am_santa bf_alice bf_emma bf_isabella bf_lily bm_daniel bm_fable bm_george bm_lewis hf_alpha hf_beta hm_omega hm_psi`.split(/\s+/u);

export const VOICES: ReadonlyArray<VoiceInfo> = [
  ...MAYA.map(([id, says]) => ({ id, name: id, says, language: "hi" as const, engine: "maya2" as const })),
  ...KOKORO.map((id) => ({
    id, name: id.charAt(3).toUpperCase() + id.slice(4), says: `${id.startsWith("b") ? "British " : ""}${id[1] === "f" ? "woman" : "man"}`,
    language: id.startsWith("h") ? "hi" as const : "en" as const, engine: "kokoro" as const,
  })),
];

/** A voice by its id or its plain name, whatever the capitals. */
export const voiceNamed = (word: string): VoiceInfo | undefined =>
  VOICES.find((v) => v.id.toLowerCase() === word.trim().toLowerCase()) ?? VOICES.find((v) => v.name.toLowerCase() === word.trim().toLowerCase());
