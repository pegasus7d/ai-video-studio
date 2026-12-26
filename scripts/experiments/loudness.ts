import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * Three ways to bring a finished film's own mix to -14 LUFS / -1.5 dBTP, on the narration and
 * beds of real runs (main checkout's manifest). Prints loudness, true peak and range of each.
 *
 *   bun scripts/experiments/loudness.ts run_a run_b ...
 */
const main = join(homedir(), "Lab/ai-video-studio");
// immutable: a WAL database nobody has open cannot be opened plain read-only.
const db = new Database(`file:${join(main, "artifacts/manifest.db")}?immutable=1`, { readonly: true });
const bin = (await resolveFfmpeg()).path;
const TARGET = "loudnorm=I=-14:TP=-1.5:LRA=11";
interface Level { i: number; tp: number; lra: number; thresh: number; offset: number; type: string }

async function measure(inputs: string[], graph: string): Promise<Level> {
  const res = await runOrThrow(bin, ["-hide_banner", "-nostats", ...inputs.flatMap((p) => ["-i", p]),
    "-filter_complex", `${graph},${TARGET}:print_format=json[a]`, "-map", "[a]", "-f", "null", "-"]);
  const m = JSON.parse(/\{[^{}]*"input_i"[^{}]*\}/u.exec(res.stderr)![0]) as Record<string, string>;
  return { i: Number(m["input_i"]), tp: Number(m["input_tp"]), lra: Number(m["input_lra"]), thresh: Number(m["input_thresh"]), offset: Number(m["target_offset"]), type: m["normalization_type"]! };
}
const show = (l: Level): string => `${l.i.toFixed(1)} LUFS, ${l.tp.toFixed(1)} dBTP, LRA ${l.lra.toFixed(1)}`;
const limited = (gain: number): string => `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=-1.5dB:level=disabled:attack=5:release=50,aresample=48000`;

await Promise.all(process.argv.slice(2).map(async (run) => {
  const row = db.query("select a.out from artifacts a join run_artifacts r on r.artifact_id=a.id where r.run_id=? and a.stage='compose'").get(run) as { out: string };
  const { timeline: t } = JSON.parse(row.out) as { timeline: { audio: Array<{ assetId: string; startMs: number; gainDb: number }>; assets: Record<string, string> } };
  const inputs = t.audio.map((a) => { const p = t.assets[a.assetId] ?? a.assetId; return isAbsolute(p) ? p : join(main, "artifacts", run, p); });
  const mix = `${t.audio.map((a, i) => `[${i}:a]aresample=48000,adelay=${a.startMs}:all=1,volume=${a.gainDb}dB[d${i}]`).join(";")};` +
    `${t.audio.map((_, i) => `[d${i}]`).join("")}amix=inputs=${t.audio.length}:normalize=0,aformat=channel_layouts=stereo`;
  const raw = await measure(inputs, mix);
  const gain = -14 - raw.i;
  const once = await measure(inputs, `${mix},${limited(gain)}`);
  const linear = `${TARGET}:measured_I=${raw.i}:measured_TP=${raw.tp}:measured_LRA=${raw.lra}:measured_thresh=${raw.thresh}:offset=${raw.offset}:linear=true`;
  const second = await runOrThrow(bin, ["-hide_banner", "-nostats", ...inputs.flatMap((p) => ["-i", p]), "-filter_complex", `${mix},${linear}:print_format=json[a]`, "-map", "[a]", "-f", "null", "-"]);
  console.log([`${run}`, `  raw            ${show(raw)}`,
    `  single pass    ${show(await measure(inputs, `${mix},${TARGET},aresample=48000`))}`,
    `  linear=true    ${show(await measure(inputs, `${mix},${linear},aresample=48000`))}  (ffmpeg used: ${/"normalization_type" : "(\w+)"/u.exec(second.stderr)?.[1]})`,
    `  gain+limit x1  ${show(once)}`,
    `  gain+limit x2  ${show(await measure(inputs, `${mix},${limited(gain - 14 - once.i)}`))}`].join("\n"));
}));
