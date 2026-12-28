import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Availability, UnitResult, WorkUnit } from "@core/provider.ts";
import type { RunContext } from "@core/run-context.ts";
import { streamJsonl } from "@core/sidecar.ts";

import type { Feeling } from "@shared/feeling.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { coverage } from "@shared/tts-groups.ts";
import { styled } from "@shared/voice-style.ts";
import { engineOf, languageOfVoice } from "@shared/voices.ts";
import { pcmWav, readMonoPcm } from "@shared/wav.ts";

/**
 * The voice tools that take a feeling (ADR 0053), which differ only in what a feeling is to them. One line a
 * call, always with the voice's own seed: a character has to sound the same in every film. Whisper hears each take, and
 * one in which the words are not there is asked again:
 * VoxCPM2 once made 29 s of noise out of a line it later said right,
 * and once went on after a line for 4 s with words of its own.
 */
const SCRIPT = resolve("sidecars/mlx_acted.py");
const python = (): string => process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
/** Where `bun run sidecar:install:voices` puts the models. */
const modelsDir = (): string => resolve(process.env["AVS_VOICES"] ?? "models/voices");
/** `MAX_EXTRA`: more letters than the line has, by this share, are words the voice made up after it. */
const TRIES = 3, MIN_COVERAGE = 0.85, MAX_EXTRA = 1.3;
/** The quietest a line is left, dBFS: a whisper came out at -41, which a film's mix buries. Its peak stops at -1. */
const QUIETEST_DB = -24, PEAK_DB = -1;

type TtsIn = Feeling & { readonly text: string; readonly voice?: string | undefined; readonly style?: string | undefined; readonly take?: number | undefined };
type TtsOut = { audioPath: string; durationMs: number; sampleRate: number; voice?: string | undefined };
interface Take { readonly audioPath: string; readonly sampleRate: number; readonly durationMs: number; readonly words: ReadonlyArray<{ readonly word: string }> }

export interface ActedVoice {
  /** The tool's own name for the voice. */
  readonly name: string;
  /** The seed of the take it was picked for. */
  readonly seed: number;
}
export interface Acting {
  readonly engine: "libra" | "zonos3" | "voxcpm2";
  readonly voices: Readonly<Record<string, ActedVoice>>;
  /** The feeling as this tool's own control, passed to the sidecar as it is; `missing` names a sound it cannot make. */
  readonly control: (voice: string, feeling: Feeling) => { readonly control: Readonly<Record<string, unknown>>; readonly missing?: string };
}

export async function actedAvailable({ engine }: Pick<Acting, "engine">): Promise<Availability> {
  try {
    await access(python());
    await access(join(modelsDir(), engine));
    return { ok: true };
  } catch {
    return { ok: false, reason: `the ${engine} voice is not on this Mac — run \`bun run sidecar:install:voices\`` };
  }
}

/** "हा हा हा", "आआआह": cries, which whisper writes down as it likes. Only words are held against what was heard. */
const CRY = /^(?:हा|ह|आ|अ|ओ|ऊ|ः|ँ|ं|ऽ)+$/u;
const spoken = (text: string): string => text.split(/[\s…!,.।?"“”-]+/u).filter((w) => w !== "" && !CRY.test(w)).join(" ");

export function lifted(pcm: Float32Array): Float32Array {
  let [power, peak] = [0, 1e-9];
  for (const x of pcm) { power += x * x; peak = Math.max(peak, Math.abs(x)); }
  const db = 10 * Math.log10(power / Math.max(1, pcm.length) + 1e-12);
  const gain = Math.min(QUIETEST_DB - db, PEAK_DB - 20 * Math.log10(peak));
  return gain <= 0 ? pcm : pcm.map((x) => x * 10 ** (gain / 20));
}

export async function* speakActed(tool: Acting, all: ReadonlyArray<WorkUnit<TtsIn>>, check: string, ctx: RunContext): AsyncIterable<UnitResult<TtsOut>> {
  const language = ctx.request.language;
  const jobs = [];
  for (const u of all) {
    const { voice, text, emotion, intensity, sound } = u.input;
    const own = voice === undefined || engineOf(voice) !== tool.engine || languageOfVoice(voice) !== language ? undefined : tool.voices[voice];
    if (voice === undefined || own === undefined) {
      yield { unitId: u.unitId, ok: false, declined: true, error: `${voice ?? "the narrator"} is not a ${language === "hi" ? "" : `"${language}" `}voice of ${tool.engine}` };
      continue;
    }
    const { control, missing } = tool.control(voice, { emotion, intensity, sound });
    if (missing !== undefined) ctx.report(u.unitId, `${voice} cannot ${missing}: the line is said without it`);
    jobs.push({ unit: u, said: voice, job: { unitId: u.unitId, text, voice: own.name, seed: own.seed + 100 * ((u.input.take ?? 1) - 1), langCode: language, control, outPath: join(ctx.workDir, tool.engine, `${u.unitId}.wav`) } });
  }
  if (jobs.length === 0) return;
  await mkdir(join(ctx.workDir, tool.engine), { recursive: true });
  const ffmpeg = (await resolveFfmpeg()).path;

  let left = jobs;
  for (let n = 0; n < TRIES && left.length > 0; n++) {
    const again: typeof jobs = [];
    const waiting = new Map(left.map((j) => [j.job.unitId, j]));
    const batch = left.map(({ job }) => ({ ...job, seed: job.seed + 1000 * n }));
    for await (const e of streamJsonl(python(), ["-I", SCRIPT], batch, {
      env: { AVS_VOICE_ENGINE: tool.engine, AVS_VOICES: modelsDir(), AVS_VOICE_CHECK: check }, signal: ctx.signal, onLog: (l) => ctx.report("tts", l),
    })) {
      if (e.type === "fatal") throw new Error(`mlx/${tool.engine} failed to load: ${e.error}`);
      if (e.type !== "result") continue;
      const j = waiting.get(e.unitId);
      if (j === undefined) continue;
      waiting.delete(e.unitId);
      if (!e.ok) { yield { unitId: e.unitId, ok: false, error: e.error }; continue; }
      const take: Take = { audioPath: String(e["audioPath"]), sampleRate: Number(e["sampleRate"]), durationMs: Number(e["audioDurationMs"]), words: e["words"] as Take["words"] };
      const [want, got] = [spoken(j.job.text), spoken(take.words.map((w) => w.word).join(" "))];
      const heard = coverage(want, [got]);
      const extra = want !== "" && coverage(got, [want]) < 1 / MAX_EXTRA;
      if (heard < MIN_COVERAGE || extra) {
        const what = heard < MIN_COVERAGE ? `${Math.round(heard * 100)} % of its words were heard` : "it has words that are not in the line";
        if (n + 1 < TRIES) { ctx.report(e.unitId, `${what} — asked again`); again.push(j); }
        else yield { unitId: e.unitId, ok: false, error: `${j.said} did not say the line in ${TRIES} tries: ${what}` };
        continue;
      }
      const pcm = lifted(await styled(await readMonoPcm(ffmpeg, take.audioPath, take.sampleRate), take.sampleRate, j.unit.input.style ?? ""));
      const audioPath = ctx.artifactPath("tts", j.unit.unitId, j.unit.inputHash, "wav");
      await mkdir(dirname(audioPath), { recursive: true });
      await writeFile(audioPath, pcmWav(pcm, take.sampleRate));
      yield { unitId: e.unitId, ok: true, paths: [audioPath], out: { audioPath, durationMs: Math.round((pcm.length / take.sampleRate) * 1000), sampleRate: take.sampleRate, voice: j.said } };
    }
    for (const id of waiting.keys()) yield { unitId: id, ok: false, error: "no result from the sidecar" };
    left = again;
  }
}
