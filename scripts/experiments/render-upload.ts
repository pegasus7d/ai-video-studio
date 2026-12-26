import { mkdirSync } from "node:fs";
import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import kenburns from "@providers/render/ffmpeg-kenburns.ts";
import hyperframes from "@providers/render/browser-hyperframes.ts";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * A recorded film through a renderer, then what YouTube would be handed (inference audit, B5
 * and fix 10): tags, audio, where the index sits, loudness. Run it from each checkout.
 *
 *   bun scripts/experiments/render-upload.ts kenburns|hyperframes <run id>
 */
const [which, run] = [process.argv[2], process.argv[3] ?? ""];
const provider = which === "hyperframes" ? hyperframes : kenburns;
const root = join(homedir(), "Lab/ai-video-studio/artifacts");
// immutable: a WAL database nobody has open cannot be opened plain read-only.
const db = new Database(`file:${join(root, "manifest.db")}?immutable=1`, { readonly: true });
const row = db.query("select a.out from artifacts a join run_artifacts r on r.artifact_id=a.id where r.run_id=? and a.stage='compose'").get(run) as { out: string };
const { timeline } = JSON.parse(row.out) as { timeline: object };
const out = resolve("artifacts/render-upload");
mkdirSync(out, { recursive: true });
const path = join(out, `${which}-${run}.mp4`);
const ctx = { artifactsDir: join(root, run), workDir: out, artifactPath: () => path, report: () => {}, signal: new AbortController().signal };
const started = performance.now();
for await (const r of provider.run([{ unitId: "render-0000", seed: 0, inputHash: "x", input: { timeline } }] as never, provider.params.parse({}) as never, ctx as never)) {
  if (!r.ok) throw new Error(r.error);
}
const wall = ((performance.now() - started) / 1000).toFixed(0);
const probe = await runCommand("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,r_frame_rate,color_range,color_space,color_transfer,color_primaries,channels,bit_rate", "-of", "compact=p=0", path], {});
const head = Buffer.from(await Bun.file(path).slice(0, 4096).arrayBuffer()).toString("latin1");
const loud = await runCommand((await resolveFfmpeg()).path, ["-hide_banner", "-nostats", "-i", path, "-vn", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], {});
const pick = (re: RegExp): string => re.exec(loud.stderr)?.[1] ?? "?";
console.log(`${which} ${run} (${wall} s)\n${probe.stdout.trim()}\nmoov ${head.includes("moov") ? "first" : "last"}; ` +
  `${pick(/I:\s+(\S+) LUFS/u)} LUFS, peak ${pick(/Peak:\s+(\S+) dBFS/u)} dBTP, LRA ${pick(/LRA:\s+(\S+) LU/u)}`);
