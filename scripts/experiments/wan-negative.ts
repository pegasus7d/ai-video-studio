import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Database } from "bun:sqlite";
import wan from "@providers/video/sdcpp-wan2.2-ti2v-5b-q4.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { motionPrompt } from "@shared/animate.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * One clip of a recorded picture, same seed, through this checkout's prompt and negative
 * prompt (inference audit, B3). Writes a 6-frame strip to compare by eye.
 *
 *   AVS_SDCPP_BIN=... AVS_WAN_GGUF_DIR=... bun scripts/experiments/wan-negative.ts <run id> <beat>
 */
const [run, beat] = [process.argv[2] ?? "", Number(process.argv[3] ?? 0)];
const root = join(homedir(), "Lab/ai-video-studio/artifacts");
// immutable: a WAL database nobody has open cannot be opened plain read-only.
const db = new Database(`file:${join(root, "manifest.db")}?immutable=1`, { readonly: true });
const out = <T>(stage: string, unit: number): T => JSON.parse((db.query(
  "select a.out from artifacts a join run_artifacts r on r.artifact_id=a.id where r.run_id=? and a.stage=? order by a.unit_id limit 1 offset ?",
).get(run, stage, unit) as { out: string }).out) as T;
const b = out<{ beats: Array<{ imagePrompt: string; style?: string }> }>("beats", 0).beats[beat]!;
const { imagePath } = out<{ imagePath: string }>("image", beat);
const dir = resolve("artifacts/wan-negative");
mkdirSync(dir, { recursive: true });
const prompt = motionPrompt(b.imagePrompt, b.style);
console.log(`still ${imagePath}\nprompt ${prompt}`);
const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`), report: (_u: string, m: string) => console.log(m), signal: new AbortController().signal };
const unit = `${run}-${beat}`;
for await (const r of wan.run([{ unitId: unit, seed: 7, inputHash: "x", input: { imagePath, prompt, width: 1080, height: 1920, durationMs: 2500 } }] as never, wan.params.parse({}) as never, ctx as never)) {
  console.log(r.ok ? "kept" : `dropped: ${r.error}`);
}
await runOrThrow((await resolveFfmpeg()).path, ["-y", "-v", "error", "-i", join(dir, `${unit}.raw.avi`), "-vf", "select='not(mod(n,9))',scale=200:-2,tile=6x1", "-frames:v", "1", join(dir, `${unit}.png`)]);
