import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { mouthAt, mouthTrack, type MouthKey, type MouthLevel } from "@shared/mouth-track.ts";
import { pcmWav, readMonoPcm } from "@shared/wav.ts";

/**
 * Corpus `character` (plan 07 §3.2, slice S11): 20 narrated sentences — real Kokoro
 * narration with the whisper timings the pipeline had for it (`evals/character/`) —
 * and, in the browser, the seven gestures.
 *
 * Mouth, per sentence, against the audio's own loudness a frame:
 *   xcorr — the shift (frames, + is late) at which mouth openness best correlates with loudness;
 *   onset — the median distance from each voiced onset to the nearest mouth opening (miss = 6).
 * A sentence passes when |xcorr| ≤ 2 and onset ≤ 2. For the envelope, xcorr is close to
 * true by construction (it IS loudness); onset is the informative half, because the
 * word gate can hold a mouth shut that the audio says is speaking.
 *
 *   bun run scripts/experiments/character.ts [--rhubarb <binary>] [--browser]
 */
const FPS = 30;
const RATE = 16_000;
const DIR = "evals/character";

interface Case { id: string; file: string; text: string; words: Array<{ word: string; startMs: number; endMs: number }> }
export type MouthFor = (c: Case, pcm: Float32Array, rate: number) => Promise<MouthKey[]>;
export interface Row { id: string; xcorr: number; onset: number; onsets: number; pass: boolean }

export const envelope = (useWords: boolean): MouthFor => async (c, pcm, rate) =>
  mouthTrack({ pcm, sampleRate: rate, fps: FPS, ...(useWords ? { words: c.words } : {}) });

/** Rhubarb's shapes as openness: X rest, A closed (M B P), B/F/G nearly shut, C/E/H open, D wide. */
const RHUBARB: Record<string, MouthLevel> = { X: 0, A: 0, B: 1, F: 1, G: 1, C: 2, E: 2, H: 2, D: 3 };
export const rhubarb = (bin: string): MouthFor => async (c, pcm, rate) => {
  const dir = mkdtempSync(join(tmpdir(), "rhubarb-"));
  writeFileSync(join(dir, "in.wav"), pcmWav(pcm, rate));
  writeFileSync(join(dir, "dialog.txt"), c.text);
  const p = Bun.spawn([bin, "-q", "-f", "json", "--extendedShapes", "GHX", "-d", join(dir, "dialog.txt"), join(dir, "in.wav")], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`rhubarb ${c.id}: ${err}`);
  const cues = (JSON.parse(out) as { mouthCues: Array<{ start: number; value: string }> }).mouthCues;
  const track: MouthKey[] = [];
  for (const cue of cues) {
    const level = RHUBARB[cue.value] ?? 0;
    if (track.at(-1)?.[1] !== level) track.push([Math.round(cue.start * 1000), level]);
  }
  return track;
};

function frameDb(pcm: Float32Array, rate: number): number[] {
  const frames = Math.ceil((pcm.length / rate) * FPS);
  const rms = Array.from({ length: frames }, (_, k) => {
    const a = Math.floor((k / FPS) * rate), b = Math.min(pcm.length, Math.floor(((k + 1) / FPS) * rate));
    let s = 0;
    for (let i = a; i < b; i++) s += pcm[i]! * pcm[i]!;
    return b > a ? Math.sqrt(s / (b - a)) : 0;
  });
  const voiced = rms.filter((r) => r > 1e-4).sort((x, y) => x - y);
  const ref = voiced[Math.floor(voiced.length * 0.95)] ?? 1;
  return rms.map((r) => (r > 1e-4 ? 20 * Math.log10(r / ref) : -120));
}

const pearson = (a: number[], b: number[]): number => {
  const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i]! - ma) * (b[i]! - mb); da += (a[i]! - ma) ** 2; db += (b[i]! - mb) ** 2; }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
};
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]!; };

export function scoreOne(id: string, track: MouthKey[], db: number[]): Row {
  const m = db.map((_, k) => mouthAt(track, (k * 1000) / FPS));
  const loud = db.map((d) => d >= -30);
  const level = db.map((d) => Math.min(1, Math.max(0, (d + 30) / 30)));
  let xcorr = 0, best = -Infinity;
  for (let d = -6; d <= 6; d++) {
    const ks = level.map((_, k) => k).filter((k) => k + d >= 0 && k + d < m.length);
    const r = pearson(ks.map((k) => m[k + d]!), ks.map((k) => level[k]!));
    if (r > best + 1e-9) { best = r; xcorr = d; }
  }
  const opens = m.map((_, j) => j).filter((j) => m[j]! > 0 && (j === 0 || m[j - 1] === 0));
  const onsets = loud.map((_, k) => k).filter((k) => loud[k] && !loud[k - 1] && !loud[k - 2]);
  const lags = onsets.map((k) => Math.min(6, ...opens.map((j) => Math.abs(j - k))));
  const onset = median(lags);
  return { id, xcorr, onset, onsets: onsets.length, pass: Math.abs(xcorr) <= 2 && onset <= 2 };
}

export async function scoreMouths(mouthFor: MouthFor): Promise<Row[]> {
  const bin = await resolveFfmpeg();
  const cases = JSON.parse(readFileSync(join(DIR, "cases.json"), "utf8")) as Case[];
  const rows: Row[] = [];
  for (const c of cases) {
    const pcm = await readMonoPcm(bin.path, join(DIR, c.file), RATE);
    rows.push(scoreOne(c.id, await mouthFor(c, pcm, RATE), frameDb(pcm, RATE)));
  }
  return rows;
}

/** In Chrome: each gesture cued at 1 s — the first frame any part leaves its rest, and frame n twice. */
async function gestures(): Promise<void> {
  const { GESTURES } = await import("@core/timeline-character.ts");
  const { TimelineV2 } = await import("@core/timeline.ts");
  const { stageComposition } = await import("@shared/composition/stage.ts");
  const { openComposition } = await import("@shared/browser-page.ts");
  const { loadRig } = await import("@shared/character/rig.ts");
  const rig = loadRig("pip");
  if (rig.kind !== "svg") throw new Error("pip is an SVG rig");
  for (const g of GESTURES) {
    const t = TimelineV2.parse({ version: 2, canvas: { width: 480, height: 360, fps: FPS }, assets: {}, segments: [{
      id: "b", kind: "body", startMs: 0, durationMs: 3500, captions: { cues: [] },
      shots: [{ id: "a", startMs: 0, durationMs: 3500, elements: [{ id: "bg", kind: "solid", color: "#203040", startMs: 0, durationMs: 3500, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 } }] }],
      overlays: [{ id: "pip", kind: "character", characterId: "pip", startMs: 0, durationMs: 3500, z: 1, frame: { x: 0, y: 0, w: 1, h: 1 }, gestures: [{ atMs: 1000, name: g }] }] }], audio: [] });
    const { page } = await stageComposition(mkdtempSync(join(tmpdir(), "gesture-")), t, "file:///x");
    const p = await openComposition({ url: `file://${page}`, width: 480, height: 360 });
    try {
      const parts = Object.keys(rig.parts);
      const pose = async (f: number) => { await p.seek(f / FPS); return Promise.all(parts.map((q) => p.rect(`[data-part="${q}"]`))); };
      const rest = JSON.stringify(await pose(20));
      let onset = -1;
      for (let f = 24; f <= 45 && onset < 0; f++) if (JSON.stringify(await pose(f)) !== rest) onset = f;
      await p.seek(1.4); const a = Buffer.from(await p.png()); await p.seek(3.2); await p.seek(1.4); const b = Buffer.from(await p.png());
      console.log(`${g.padEnd(8)} first moved frame ${onset} (cue 30, ${onset - 30 >= 0 ? "+" : ""}${onset - 30}) · frame 42 twice identical: ${a.equals(b)}`);
    } finally { await p.close(); }
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--rhubarb");
  const runs: Array<[string, MouthFor]> = [["envelope + stt gate", envelope(true)], ["envelope, loudness only", envelope(false)]];
  if (at >= 0) runs.push(["rhubarb (pocketsphinx, dialog)", rhubarb(args[at + 1]!)]);
  for (const [name, f] of runs) {
    const started = Date.now();
    const rows = await scoreMouths(f);
    console.log(`\n${name}: ${rows.filter((r) => r.pass).length}/${rows.length} pass · ${Date.now() - started} ms`);
    for (const r of rows) console.log(`  ${r.id} xcorr ${r.xcorr >= 0 ? "+" : ""}${r.xcorr} · onset ${r.onset} over ${r.onsets} ${r.pass ? "" : " FAIL"}`);
  }
  if (args.includes("--browser")) await gestures();
}
