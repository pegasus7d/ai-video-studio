import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * How a character's voice is changed, in words (ADR 0051). Neither voice tool takes a mood, so a style is a change to
 * the recording: how low it is, how fast, and an echo. Words that are none of these are a note, and change no sound.
 */
interface Effect { readonly word: string; readonly heard: RegExp; readonly pitch?: number; readonly speed?: number; readonly echo?: true; readonly against?: string }
const EFFECTS: ReadonlyArray<Effect> = [
  { word: "deep", heard: /\b(?:deep|low|heav)\w*/iu, pitch: 0.88, against: "high" },
  { word: "high", heard: /\b(?:high|squeak)\w*/iu, pitch: 1.12, against: "deep" },
  { word: "eerie", heard: /\b(?:eer[iy]|spook|ghost|creep|haunt|scar[iy])\w*/iu, pitch: 0.95, speed: 0.95, echo: true },
  { word: "slow", heard: /\bslow\w*/iu, speed: 0.88, against: "fast" },
  { word: "fast", heard: /\b(?:fast|quick)\w*/iu, speed: 1.12, against: "slow" },
];
export const STYLE_WORDS = "deep, high, eerie, slow or fast";

const found = (style: string): Array<{ effect: Effect; very: boolean }> => EFFECTS.flatMap((effect) => {
  const m = effect.heard.exec(style);
  return m === null ? [] : [{ effect, very: /\bvery\s+$/iu.test(style.slice(0, m.index)) }];
});

/** The words of a style that change the sound, always written the same way; "" when none does. */
export const styleWords = (style: string): string => found(style).map(({ effect, very }) => `${very ? "very " : ""}${effect.word}`).join(", ");

/** A style with more or less of one thing: said twice it is "very", its opposite goes, and the rest stays as written. */
export function restyle(style: string, word: string, how: "more" | "less"): string {
  const effect = EFFECTS.find((e) => e.word === word);
  const had = found(style).some((f) => f.effect === effect);
  const against = EFFECTS.find((e) => e.word === effect?.against);
  const rest = style.split(",").map((s) => s.trim()).filter((s) => s !== "" && effect?.heard.test(s) !== true && against?.heard.test(s) !== true);
  return [...rest, ...(how === "less" ? [] : [had ? `very ${word}` : word])].join(", ");
}

/** A recording in its style: the same samples back when the style changes nothing. */
export async function styled(pcm: Float32Array, sampleRate: number, style: string): Promise<Float32Array> {
  const effects = found(style);
  if (effects.length === 0) return pcm;
  const amount = (of: "pitch" | "speed") => effects.reduce((x, { effect, very }) => x * (effect[of] ?? 1) ** (very ? 2 : 1), 1);
  const [pitch, speed] = [amount("pitch"), amount("speed")];
  const echo = effects.find((e) => e.effect.echo === true);
  const filter = [
    `asetrate=${Math.round(sampleRate * pitch)}`, `aresample=${sampleRate}`, `atempo=${(speed / pitch).toFixed(4)}`,
    ...(echo === undefined ? [] : [`aecho=0.8:0.85:60|130:${echo.very ? "0.5|0.35" : "0.35|0.2"}`]),
  ].join(",");
  const raw = ["-f", "f32le", "-ar", String(sampleRate), "-ac", "1"];
  const proc = Bun.spawn([(await resolveFfmpeg()).path, "-v", "error", ...raw, "-i", "pipe:0", "-af", filter, ...raw, "pipe:1"],
    { stdin: new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), stdout: "pipe", stderr: "pipe" });
  const [bytes, err, code] = await Promise.all([new Response(proc.stdout).arrayBuffer(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`ffmpeg could not change the voice: ${err.trim()}`);
  return new Float32Array(bytes);
}
