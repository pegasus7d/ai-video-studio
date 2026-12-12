/**
 * The owner's caption preview, in seconds and with ffmpeg only: each preset (pop, pill,
 * plate) burned onto frames of real runs, one comparison sheet PNG per preset, and a 6 s
 * clip each. No pipeline run, no browser, no model.
 *
 *   bun run caption:preview [--out artifacts/caption-preview] [--clip run_x@4]
 *     [run_id[@s,s,s] ...]   (frames at the given seconds; none given: the brightest,
 *                             darkest and median-bright seconds of the run)
 *
 * Each run's captionless base film is rendered once (ultrafast) from its compose
 * timeline and cached in the output folder; every preset after that is a subtitle burn.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { TimelineV1 } from "@core/timeline.ts";
import { presetAss } from "@shared/ass-presets.ts";
import { FONTS_DIR, loadBrand } from "@shared/brand.ts";
import { CAPTION_PRESETS } from "@shared/composition/caption-presets.ts";
import { buildRenderArgs } from "@shared/ffmpeg.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

const ARTIFACTS = process.env.AVS_ARTIFACTS ?? join(process.env.HOME ?? "", "Lab/ai-video-studio/artifacts");
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = argv.indexOf(name);
  return i >= 0 ? (argv.splice(i, 2)[1] ?? fallback) : fallback;
};
const out = resolve(flag("--out", "artifacts/caption-preview"));
const clipArg = flag("--clip", "run_mxkhw9gg@3");
const runs = (argv.length > 0 ? argv : ["run_mxkhpf9a", "run_mxkhw9gg@6,20,28"]).map((a) => {
  const [id = "", at] = a.split("@");
  return { id, at: at?.split(",").map(Number) };
});
mkdirSync(out, { recursive: true });
const ff = (await resolveFfmpeg()).path;
const kit = loadBrand();

const sh = (args: string[]): Buffer => {
  const r = Bun.spawnSync([ff, "-v", "error", "-y", ...args]);
  if (r.exitCode !== 0) throw new Error(`ffmpeg ${args.join(" ")}\n${r.stderr.toString()}`);
  return r.stdout;
};

function timelineOf(id: string): TimelineV1 {
  const dir = join(ARTIFACTS, id, "compose");
  const file = readdirSync(dir).flatMap((p) => readdirSync(join(dir, p)).map((f) => join(dir, p, f))).find((f) => f.endsWith(".json"));
  if (file === undefined) throw new Error(`${id}: no compose timeline under ${dir}`);
  return TimelineV1.parse(JSON.parse(readFileSync(file, "utf8")));
}

/** The run's film with no captions, once. */
function base(id: string, t: TimelineV1): string {
  const path = join(out, `base-${id}.mp4`);
  if (existsSync(path)) return path;
  const assetPaths = new Map(Object.entries(t.assets).map(([k, rel]) => [k, isAbsolute(rel) ? rel : join(ARTIFACTS, id, rel)]));
  const args = buildRenderArgs({ timeline: t, assetPaths, outPath: path, crf: 23, preset: "ultrafast", fit: "blur" });
  sh(args.filter((a) => a !== "-y"));
  return path;
}

/** Brightest, darkest and median-bright whole seconds: one 1x1 grey pixel per second. */
function pickSeconds(film: string, durationS: number): number[] {
  const px = sh(["-i", film, "-vf", "fps=1,scale=1:1,format=gray", "-f", "rawvideo", "-"]);
  const s = [...px].map((v, i) => ({ i: Math.min(i + 0.5, durationS - 0.5), v })).sort((a, b) => a.v - b.v);
  return [s.at(-1), s[0], s[Math.floor(s.length / 2)]].map((x) => x?.i ?? 0);
}

const filter = (ass: string): string => `subtitles=filename='${ass}':fontsdir='${resolve(FONTS_DIR)}'`;
const prepared = runs.map(({ id, at }) => {
  const t = timelineOf(id);
  const film = base(id, t);
  const cues = t.segments.flatMap((s) => s.captions);
  const seconds = at ?? pickSeconds(film, t.segments.reduce((d, s) => d + s.durationMs, 0) / 1000);
  // A frame at the middle of the word spoken nearest each second, so one is always lit.
  const times = seconds.map((s) => {
    const w = cues.reduce((a, b) => (Math.abs((b.startMs + b.endMs) / 2000 - s) < Math.abs((a.startMs + a.endMs) / 2000 - s) ? b : a));
    return (w.startMs + w.endMs) / 2000;
  });
  return { id, t, film, cues, times };
});

const written: string[] = [];
for (const preset of CAPTION_PRESETS) {
  const tiles: string[] = [];
  for (const r of prepared) {
    const ass = join(out, `${r.id}-${preset}.ass`);
    writeFileSync(ass, presetAss(r.cues, r.t.canvas, kit, preset));
    for (const s of r.times) {
      const tile = join(out, `tile-${r.id}-${preset}-${s.toFixed(2)}.png`);
      // Input seek with -copyts keeps the subtitle clock on the film's.
      sh(["-ss", String(s), "-copyts", "-i", r.film, "-vf", `${filter(ass)},scale=iw/2:-2`, "-frames:v", "1", tile]);
      tiles.push(tile);
    }
  }
  const sheet = join(out, `sheet-${preset}.png`);
  const cols = 3;
  const layout = tiles.map((_, i) => `${(i % cols) === 0 ? "0" : Array.from({ length: i % cols }, () => "w0").join("+")}_${Math.floor(i / cols) === 0 ? "0" : Array.from({ length: Math.floor(i / cols) }, () => "h0").join("+")}`).join("|");
  sh([...tiles.flatMap((p) => ["-i", p]), "-filter_complex", `xstack=inputs=${tiles.length}:layout=${layout}:fill=black`, sheet]);
  written.push(sheet);

  const [clipId = "", clipAt = "0"] = clipArg.split("@");
  const c = prepared.find((r) => r.id === clipId) ?? prepared[0];
  if (c !== undefined) {
    const clip = join(out, `clip-${preset}.mp4`);
    sh(["-ss", clipAt, "-copyts", "-i", c.film, "-t", "6", "-vf", filter(join(out, `${c.id}-${preset}.ass`)),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-movflags", "+faststart", clip]);
    written.push(clip);
  }
}
for (const r of prepared) console.log(`${r.id}: frames at ${r.times.map((s) => `${s.toFixed(2)} s`).join(", ")}`);
for (const p of written) console.log(p);
