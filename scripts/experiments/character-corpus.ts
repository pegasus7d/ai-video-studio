/**
 * How evals/character/ was built (once, 2026-12-12): the 14 real Kokoro clips and their whisper
 * timings from a read-only copy of the main checkout's manifest; the six longest split at their
 * longest pause near the middle (a word straddling the cut belongs to both halves) to make 20.
 *
 *   bun run scripts/experiments/character-corpus.ts <copy of manifest.db> evals/character
 */
import { Database } from "bun:sqlite";
import { writeFileSync } from "node:fs";
const [dbPath, outDir] = process.argv.slice(2) as [string, string];
const db = new Database(dbPath, { readonly: true });
type W = { word: string; startMs: number; endMs: number };
const tts = db.query(`select run_id r, unit_id u, out from artifacts where provider_id='mlx/kokoro'`).all() as Array<{ r: string; u: string; out: string }>;
const stt = new Map((db.query(`select run_id r, unit_id u, out from artifacts where provider_id='mlx/whisper-small'`).all() as Array<{ r: string; u: string; out: string }>)
  .map((a) => [`${a.r}/${a.u.replace("stt", "tts")}`, (JSON.parse(a.out) as { words: W[] }).words]));
const clips = tts.map((a) => { const o = JSON.parse(a.out); return { key: `${a.r}/${a.u}`, path: o.audioPath as string, ms: o.durationMs as number, words: stt.get(`${a.r}/${a.u}`) ?? [] }; })
  .sort((a, b) => b.ms - a.ms);
async function pcm(path: string): Promise<Float32Array> {
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { stdout: "pipe" });
  return new Float32Array(await new Response(p.stdout).arrayBuffer());
}
function cutAt(x: Float32Array): number {
  const hop = 160, rms: number[] = [];
  for (let i = 0; i + hop <= x.length; i += hop) { let s = 0; for (let j = i; j < i + hop; j++) s += x[j]! * x[j]!; rms.push(Math.sqrt(s / hop)); }
  const ref = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.95)]!;
  let best = [0, 0], run = 0;
  for (let k = Math.floor(rms.length * 0.35); k < rms.length * 0.65; k++) {
    if (rms[k]! < ref * 0.0178) { run++; if (run > best[1]!) best = [k - run + 1, run]; } else run = 0;
  }
  return Math.round((best[0]! + best[1]! / 2) * 10); // ms
}
const pieces: Array<{ src: string; path: string; fromMs: number; toMs: number; words: W[] }> = [];
for (const [i, c] of clips.entries()) {
  if (i < 6) {
    const cut = cutAt(await pcm(c.path));
    pieces.push({ src: c.key, path: c.path, fromMs: 0, toMs: cut, words: c.words.filter((w) => w.startMs < cut).map((w) => ({ ...w, endMs: Math.min(w.endMs, cut) })) });
    pieces.push({ src: c.key, path: c.path, fromMs: cut, toMs: c.ms, words: c.words.filter((w) => w.endMs > cut).map((w) => ({ ...w, startMs: Math.max(0, w.startMs - cut), endMs: w.endMs - cut })) });
  } else pieces.push({ src: c.key, path: c.path, fromMs: 0, toMs: c.ms, words: c.words });
}
const cases = [];
for (const [i, p] of pieces.entries()) {
  const id = `s${String(i + 1).padStart(2, "0")}`;
  const proc = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-ss", String(p.fromMs / 1000), "-to", String(p.toMs / 1000), "-i", p.path, "-ac", "1", "-c:a", "libopus", "-b:a", "32k", "-map_metadata", "-1", `${outDir}/${id}.ogg`]);
  await proc.exited;
  cases.push({ id, file: `${id}.ogg`, from: `${p.src} ${p.fromMs}-${p.toMs} ms`, text: p.words.map((w) => w.word).join(" "), words: p.words });
}
writeFileSync(`${outDir}/cases.json`, JSON.stringify(cases, null, 1) + "\n");
console.log(cases.length, "cases");
