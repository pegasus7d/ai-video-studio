import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { hashJson } from "@core/hash.ts";
import { providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { VoiceInfo } from "@shared/voice-list.ts";
import { styleWords } from "@shared/voice-style.ts";

/** What every voice says when it is tried. */
const LINE = { en: "Hello there. Come closer, and I will tell you a story.", hi: "नमस्ते, पास आओ। आज मैं तुम्हें एक कहानी सुनाऊँगा।" } as const;
const making = new Map<string, Promise<string>>();

/** Where the sample of a voice in a style is kept, made or not. */
export function samplePath(voice: VoiceInfo, style: string, dir = "artifacts/cast"): string {
  return resolve(dir, `${hashJson({ voice: voice.id, style: styleWords(style), line: LINE[voice.language] }).slice(0, 24)}.wav`);
}

/** A short line in that voice, by the same tool and the same change of sound as in a film. Made once, on the Mac, then kept. */
export async function voiceSample(voice: VoiceInfo, style: string, dir?: string): Promise<string> {
  const path = samplePath(voice, style, dir);
  if (existsSync(path)) return path;
  const busy = making.get(path) ?? make(voice, styleWords(style), path).finally(() => making.delete(path));
  making.set(path, busy);
  return await busy;
}

async function make(voice: VoiceInfo, style: string, path: string): Promise<string> {
  const tool = providersFor("tts").find((p) => p.meta.id === `mlx/${voice.engine}`)!;
  const there = await tool.isAvailable();
  if (!there.ok) throw new Error(there.reason);
  const workDir = await mkdtemp(join(tmpdir(), "avs-sample-"));
  try {
    const out = join(workDir, "sample.wav");
    const ctx = { workDir, artifactPath: () => out, report: () => undefined, signal: new AbortController().signal, request: { language: voice.language } } as unknown as RunContext;
    const input = { text: LINE[voice.language], voice: voice.id, ...(style === "" ? {} : { style }) };
    for await (const r of tool.run([{ unitId: "sample", inputHash: "sample", seed: 1, input }] as never, tool.params.parse({}), ctx)) {
      if (!r.ok) throw new Error(r.error);
    }
    await mkdir(resolve(path, ".."), { recursive: true });
    await Bun.write(`${path}.part`, Bun.file(out));
    await rename(`${path}.part`, path);
    return path;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
