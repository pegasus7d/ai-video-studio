import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { coverage, cutPoints, groupLines } from "@shared/tts-groups.ts";
import { engineOf } from "@shared/voices.ts";
import { styled } from "@shared/voice-style.ts";
import { pcmWav, readMonoPcm } from "@shared/wav.ts";
import "@stages/tts/schema.ts";

/**
 * Maya 2 Native (Apache-2.0), voice Ritvik: the Hindi voice the owner picked over Kokoro's
 * (ADR 0032 addendum; whisper round-trip CER 0.0 % against Kokoro's 3.2 %). A run in any
 * other language is passed on, unspoken, to the next voice in the chain — Kokoro — so an
 * English film is byte-identical.
 *
 * Lines go three to a call, 40 words at most (`groupLines`); the sidecar returns what whisper-large-v3-turbo
 * heard, a group that came back short (a dropped line, as the Ishwari arm did) is asked once
 * more with another seed, and the group's audio is cut into one clip per shot at the pauses
 * between lines (`cutPoints`). In a film whose characters talk (ADR 0044) each line is in its speaker's voice, and
 * a call has the lines of one voice only.
 */
const SCRIPT = resolve("sidecars/mlx_maya.py");
const python = (): string => process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
/** Under this share of the text heard, a line was dropped. A whole line is ≥ 25 % of a group. */
const MIN_COVERAGE = 0.85;

type Take = { audioPath: string; sampleRate: number; durationMs: number; words: Array<{ word: string; startMs: number; endMs: number }> };
type Job = { unitId: string; text: string; outPath: string; voice: string; langCode: string; seed: number };

export default defineProvider<"tts", { voice: string; languages: string[]; model: string; check: string }>({
  meta: {
    id: "mlx/maya2", stage: "tts", backend: "mlx",
    // 2.5 B params in bf16 (5.06 GB) plus whisper-large-v3-turbo (1.6 GB) resident beside it.
    ramGB: 7.5, heavy: true, costPerUnit: 0, quality: 0.9, version: "1.2.0",
  },
  params: z.strictObject({
    /** A Maya 2 voice; the Hindi-trained ones are Ishwari, Vrinda, Nivedita, Tanushree, Ritvik, Abhay, Shaunak, Akshat. */
    voice: z.string().min(1).default("Ritvik"),
    /** The run languages this voice speaks; any other is passed to the next voice in the chain. */
    languages: z.array(z.string().regex(/^[a-z]{2}$/u)).default(["hi"]),
    model: z.string().default("maya-research/maya2-native"),
    /** The whisper that checks each group was spoken whole and finds the pauses to cut at. */
    check: z.string().default("mlx-community/whisper-large-v3-turbo"),
  }),
  weights: (params) => [params.model, "kyutai/moshiko-pytorch-bf16", params.check],
  async isAvailable() {
    try {
      await access(python());
      await access(SCRIPT);
      return { ok: true };
    } catch {
      return { ok: false, reason: "sidecar venv missing — run `bun run sidecar:install`" };
    }
  },

  async *run(all, params, ctx) {
    if (all.length === 0) return;
    const language = ctx.request.language;
    if (!params.languages.includes(language)) {
      for (const u of all) yield { unitId: u.unitId, ok: false, declined: true, error: `speaks ${params.languages.join(", ")}, not ${language}` };
      return;
    }

    const units = all.filter((u) => u.input.voice === undefined || engineOf(u.input.voice) === "maya2");
    for (const u of all) if (!units.includes(u)) yield { unitId: u.unitId, ok: false, declined: true, error: `${u.input.voice} is not a voice of Maya's` };
    if (units.length === 0) return;

    const texts = units.map((u) => u.input.text);
    const voices = units.map((u) => u.input.voice ?? params.voice);
    const groups = [...new Set(voices)].flatMap((voice) => {
      const theirs = [...units.keys()].filter((i) => voices[i] === voice);
      return groupLines(theirs.map((i) => texts[i]!)).map((g) => g.map((k) => theirs[k]!));
    });
    const jobs: Job[] = groups.map((g, n) => {
      const id = `maya-${String(n).padStart(4, "0")}`;
      return { unitId: id, text: g.map((i) => texts[i]).join("\n"), outPath: join(ctx.workDir, "maya", `${id}.wav`), voice: voices[g[0]!]!, langCode: language, seed: units[g[0]!]!.seed };
    });
    await mkdir(join(ctx.workDir, "maya"), { recursive: true });
    const speak = async (batch: Job[]): Promise<Map<string, Take | string>> => {
      const got = new Map<string, Take | string>();
      for await (const e of streamJsonl(python(), ["-I", SCRIPT], batch, {
        env: { AVS_MAYA_MODEL: params.model, AVS_MAYA_CHECK: params.check }, signal: ctx.signal, onLog: (l) => ctx.report("tts", l),
      })) {
        if (e.type === "fatal") throw new Error(`mlx/maya2 failed to load: ${e.error}`);
        if (e.type !== "result") continue;
        got.set(e.unitId, e.ok
          ? { audioPath: String(e["audioPath"]), sampleRate: Number(e["sampleRate"]), durationMs: Number(e["audioDurationMs"]), words: e["words"] as Take["words"] }
          : e.error);
      }
      return got;
    };
    const covered = (job: Job, take: Take | string | undefined): number =>
      (typeof take === "object" ? coverage(job.text, take.words.map((w) => w.word)) : 0);

    const takes = await speak(jobs);
    // Retry once, in a second spawn: a short take is rare, and the jobs go in before the first result is back.
    const short = jobs.filter((j) => typeof takes.get(j.unitId) === "object" && covered(j, takes.get(j.unitId)) < MIN_COVERAGE);
    if (short.length > 0) {
      for (const j of short) ctx.report("tts", `${j.unitId} came back short (${Math.round(covered(j, takes.get(j.unitId)) * 100)} % of its text heard) — asked again`);
      const again = short.map((j) => ({ ...j, seed: j.seed + 1000, outPath: j.outPath.replace(/\.wav$/u, "-again.wav") }));
      const retaken = await speak(again);
      for (const j of again) {
        if (covered(j, retaken.get(j.unitId)) > covered(j, takes.get(j.unitId))) takes.set(j.unitId, retaken.get(j.unitId)!);
        if (covered(j, takes.get(j.unitId)) < MIN_COVERAGE) ctx.report("tts", `${j.unitId} still short after a retry — kept the longer take`);
      }
    }

    const ffmpeg = (await resolveFfmpeg()).path;
    for (const [n, group] of groups.entries()) {
      const job = jobs[n]!;
      const take = takes.get(job.unitId);
      if (typeof take !== "object") {
        for (const i of group) yield { unitId: units[i]!.unitId, ok: false, error: take ?? "no result from the sidecar" };
        continue;
      }
      const pcm = await readMonoPcm(ffmpeg, take.audioPath, take.sampleRate);
      const bounds = [0, ...cutPoints(group.map((i) => texts[i]!), take.words), take.durationMs];
      for (const [k, i] of group.entries()) {
        const unit = units[i]!;
        const [from, to] = [bounds[k]!, bounds[k + 1]!].map((ms) => Math.round((ms / 1000) * take.sampleRate));
        const audioPath = ctx.artifactPath("tts", unit.unitId, unit.inputHash, "wav");
        await mkdir(dirname(audioPath), { recursive: true });
        const spoken = await styled(pcm.subarray(from, to), take.sampleRate, unit.input.style ?? "");
        await writeFile(audioPath, pcmWav(spoken, take.sampleRate));
        yield { unitId: unit.unitId, ok: true, paths: [audioPath], out: { audioPath, durationMs: Math.round((spoken.length / take.sampleRate) * 1000), sampleRate: take.sampleRate, voice: job.voice } };
      }
    }
  },
});
