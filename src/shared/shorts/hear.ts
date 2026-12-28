import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { streamJsonl } from "@core/sidecar.ts";
import { hashJson } from "@core/hash.ts";
import type { EpisodeFolder } from "@shared/channel/episode-folder.ts";
import { type Heard } from "@shared/shorts/moments.ts";
import { shortsDir } from "@shared/shorts/shorts-file.ts";

/** What is said in an episode and when, by Whisper, once: kept in `shorts/work/` for as long as the film is the same file. */
const MODEL = "mlx-community/whisper-small-mlx";
export async function hearEpisode(e: EpisodeFolder, language: string, onLog?: (line: string) => void): Promise<Heard[]> {
  const { size, mtimeMs } = statSync(e.film), work = join(shortsDir(e), "work");
  const file = join(work, `words-${hashJson({ size, mtimeMs, language, MODEL }).slice(0, 12)}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Heard[];
  const python = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
  if (!existsSync(python)) throw new Error("Whisper is not installed: run `bun run sidecar:install`");
  const jobs = [{ unitId: "film", audioPath: e.film, unknown: true, language }];
  for await (const event of streamJsonl(python, ["-I", resolve("sidecars/mlx_stt.py")], jobs, { env: { AVS_STT_MODEL: MODEL }, ...(onLog === undefined ? {} : { onLog }) })) {
    if (event.type === "fatal" || (event.type === "result" && !event.ok)) throw new Error(`Whisper could not listen to the film: ${event.error}`);
    if (event.type !== "result") continue;
    const words = event["words"] as Heard[];
    mkdirSync(work, { recursive: true });
    writeFileSync(file, JSON.stringify(words));
    return words;
  }
  throw new Error("Whisper ended without an answer");
}
