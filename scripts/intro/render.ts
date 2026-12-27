// A series' intro, and an episode's title card in the same gold (ADR 0052). Drawn frame by frame from
// page.html in the Chrome this machine has, so nothing is timed by a clock; then checked.
//
//   bun run scripts/intro/render.ts intro <intro.json> --out series/<id>/intro.mp4 [--work <dir>] [--fresh]
//   bun run scripts/intro/render.ts card --kicker "भाग 1" --title "आधी रात का वचन" --ground first-scene.png --out <film>/title-card.mp4
//       [--line said.wav [--name-at 1.4] [--music theme.wav [--music-from 13.9]]]
//
// A card is 2.5 s and silent. With --line it is spoken: it lasts as long as the line and half a second more, the
// title appears when the name is said (after the line's longest pause, or at --name-at seconds), and the line is
// laid at -16 LUFS over a soft bed of --music, taken from --music-from seconds, which goes out with the picture.
//
// intro.json, its paths beside it:
//   banner       the channel banner (16:9); its words are cut out of it and kept sharp
//   wordsBox     [left, top, right, bottom] of those words in the banner's own pixels
//   logo         the round logo on a dark ground;  logoBlack: that ground's level, 0–1 (0.135)
//   presents     the line under the logo;          title: the series' name
//   titleGround  the picture behind the title
//   clips        optional [under the banner and logo, under the title]: painted clips used in place of both pictures
//   music        optional 7 s of sound, else silence;   face: the font (Tiro Devanagari Hindi)
//
// The intro is two layers in --work (a temp folder without it): bg-html.mov, and overlay.mov with alpha (words,
// logo, title, dust, fades), which is used again as it is unless --fresh.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { findChrome } from "@shared/browser-page.ts";
import { cardTiming, lufsOf, pausesOf, soundGraph } from "./line.ts";

const [mode, ...rest] = process.argv.slice(2);
const flag = (name: string): string | undefined => { const i = rest.indexOf(`--${name}`); return i < 0 ? undefined : rest[i + 1]; };
const need = (name: string): string => flag(name) ?? fail(`--${name} is needed`);
function fail(why: string): never { console.error(why); process.exit(2); }
if (mode !== "intro" && mode !== "card") fail("intro <intro.json> --out <file>, or card --kicker … --title … --ground <picture> --out <file>");

const W = 1920, H = 1080, FPS = 30, CUT = [3.2, 3.8] as const;
const said = mode === "card" && flag("line") !== undefined ? resolve(need("line")) : undefined;
const heard = said === undefined ? undefined : pausesOf("ffmpeg", said);
const spoken = heard === undefined ? undefined : cardTiming(heard.seconds, heard.pauses, flag("name-at") === undefined ? undefined : Number(flag("name-at")));
const SECONDS = mode === "card" ? spoken?.seconds ?? 2.5 : 7, FRAMES = Math.round(FPS * SECONDS);
const out = resolve(need("out")), fresh = rest.includes("--fresh");
const work = resolve(flag("work") ?? mkdtempSync(join(tmpdir(), "intro-")));
mkdirSync(work, { recursive: true });
mkdirSync(dirname(out), { recursive: true });
copyFileSync(join(import.meta.dir, "page.html"), join(work, "page.html"));

async function ffmpeg(a: string[]): Promise<string> {
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-y", ...a], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [text, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`ffmpeg ${a.join(" ")}\n${err}`);
  return text + err;
}
const made = (f: string): boolean => !fresh && existsSync(join(work, f));
// Grain over the whole picture breaks up the banding a soft glow gets in 8-bit video.
const FINISH = "noise=alls=3:allf=t,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p";
const ENCODE = ["-c:v", "libx264", "-preset", "slow", "-crf", "18", "-r", String(FPS), "-colorspace", "bt709", "-color_primaries", "bt709",
  "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"];
const SILENCE = ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"];

/** Draws one layer of the page into `sink` (ffmpeg's arguments after its piped input); says which frames repeat. */
async function draw(query: string, config: object, alpha: boolean, sink: string[]): Promise<string[]> {
  const browser = await chromium.launch({ executablePath: findChrome(), args: ["--force-color-profile=srgb", "--font-render-hinting=none"] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.addInitScript(`window.CONFIG = ${JSON.stringify(config)}`);
  await page.goto(`file://${join(work, "page.html")}?${query}`);
  await page.evaluate("window.ready");
  if ((await page.evaluate("window.frames")) !== FRAMES) throw new Error("the page and this script disagree on the length");
  if (!(await page.evaluate("window.fontOk"))) console.warn("warning: the face did not load; a fallback was used");
  const enc = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-", ...sink], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const seen = new Map<string, number>(), repeats: string[] = [];
  for (let n = 0; n < FRAMES; n++) {
    await page.evaluate(`window.draw(${n})`);
    const png = await page.screenshot({ type: "png", omitBackground: alpha });
    const hash = createHash("md5").update(png).digest("hex");
    if (seen.has(hash)) repeats.push(`${query} ${n}=${seen.get(hash)}`);
    seen.set(hash, n);
    enc.stdin.write(png);
    if (n % 30 === 0) { await enc.stdin.flush(); console.log(`${query} frame ${n}/${FRAMES}`); }
  }
  await enc.stdin.end();
  const err = await new Response(enc.stderr).text();
  if ((await enc.exited) !== 0) throw new Error(err);
  await browser.close();
  return repeats;
}

let repeats: string[] = [];
if (mode === "card") {
  await ffmpeg(["-i", resolve(need("ground")), "-frames:v", "1", join(work, "card-ground.png")]);
  const config = { face: flag("face") ?? "Tiro Devanagari Hindi", kicker: flag("kicker") ?? "", title: need("title"), ...(spoken ?? {}) };
  const music = flag("music");
  repeats = await draw("mode=card", config, false, said === undefined || spoken === undefined
    ? [...SILENCE, "-vf", FINISH, ...ENCODE, "-shortest", out]
    : ["-i", said, ...(music === undefined ? [] : ["-i", resolve(music)]), "-filter_complex",
      `[0:v]${FINISH}[v];${soundGraph({ line: 1, ...(music === undefined ? {} : { music: 2, musicFrom: Number(flag("music-from") ?? 0) }), lineLufs: lufsOf("ffmpeg", said), seconds: spoken.seconds })}`,
      "-map", "[v]", "-map", "[a]", ...ENCODE, "-t", String(spoken.seconds), out]);
} else {
  const file = resolve(rest[0] ?? fail("which intro.json?")), at = (p: string): string => resolve(dirname(file), p);
  const c = JSON.parse(readFileSync(file, "utf8")) as {
    banner: string; wordsBox: [number, number, number, number]; logo: string; logoBlack?: number; presents: string; title: string;
    titleGround: string; clips?: [string, string]; music?: string; face?: string;
  };
  const config = { face: c.face ?? "Tiro Devanagari Hindi", presents: c.presents, title: c.title };

  // The banner's words sit in one soft-edged box. words.png is that box with the black taken out (how bright a
  // pixel is becomes how solid it is); banner-bg.png is the banner with the box filled by a blur of itself.
  const [x0, y0, x1, y1] = c.wordsBox;
  const BOX = `clip((X-${x0})/40,0,1)*clip((${x1}-X)/40,0,1)*clip((Y-${y0})/35,0,1)*clip((${y1}-Y)/35,0,1)`;
  const SOLID = "clip(2.2*(max(r(X,Y),max(g(X,Y),b(X,Y)))-14),0,255)";
  const lift = (ch: string): string => `clip(${ch}(X,Y)*255/max(${SOLID},1),0,255)`;
  if (!made("banner-bg.png")) {
    await ffmpeg(["-i", at(c.banner), "-filter_complex",
      `[0:v]format=gbrp,split=3[keep][soft][m];[soft]gblur=sigma=60[soft];[m]geq=r='255*${BOX}':g='255*${BOX}':b='255*${BOX}'[m];[keep][soft][m]maskedmerge`,
      "-frames:v", "1", join(work, "banner-bg.png")]);
  }
  if (!made("words.png")) {
    await ffmpeg(["-i", at(c.banner), "-vf", `format=rgba,geq=r='${lift("r")}':g='${lift("g")}':b='${lift("b")}':a='${SOLID}*${BOX}'`, "-frames:v", "1", join(work, "words.png")]);
  }
  // The logo's ground is lifted to black and only the disc inside its ring is kept, so it sits on any ground with no edge.
  if (!made("logo.png")) {
    const black = c.logoBlack ?? 0.135;
    await ffmpeg(["-i", at(c.logo), "-vf",
      `colorlevels=rimin=${black}:gimin=${black}:bimin=${black},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip((0.4967*W-hypot(X-W/2,Y-H/2))/(W/100),0,1)'`,
      "-frames:v", "1", join(work, "logo.png")]);
  }
  if (!made("title-ground.png")) await ffmpeg(["-i", at(c.titleGround), "-frames:v", "1", join(work, "title-ground.png")]);

  if (c.clips === undefined && !made("bg-html.mov")) repeats.push(...await draw("layer=bg", config, false, ["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le", "-r", String(FPS), join(work, "bg-html.mov")]));
  if (!made("overlay.mov")) repeats.push(...await draw("layer=fg", config, true, ["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", "-alpha_bits", "16", "-r", String(FPS), join(work, "overlay.mov")]));

  // A painted clip is fitted to the frame and brought to 30 fps by building the frames in between (it is smoke
  // and fog; repeating frames would stutter). The two are dissolved where the page dissolves its own.
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},minterpolate=fps=${FPS}:mi_mode=mci,setsar=1,format=yuv444p10le`;
  const inputs = c.clips === undefined ? ["-i", join(work, "bg-html.mov")] : c.clips.flatMap((p) => ["-i", at(p)]);
  const n = inputs.length / 2;
  const ground = c.clips === undefined ? "[0:v]format=yuv444p10le[g];"
    : `[0:v]${fit},trim=0:${CUT[1]},setpts=PTS-STARTPTS[a];[1:v]${fit},trim=0:${SECONDS - CUT[0]},setpts=PTS-STARTPTS[b];[a][b]xfade=transition=fade:duration=${(CUT[1] - CUT[0]).toFixed(2)}:offset=${CUT[0]}[g];`;
  await ffmpeg([...inputs, "-i", join(work, "overlay.mov"), ...(c.music === undefined ? SILENCE : ["-i", at(c.music)]),
    "-filter_complex", `${ground}[g][${n}:v]overlay=format=auto:alpha=straight,${FINISH}[v]`,
    "-map", "[v]", "-map", `${n + 1}:a`, "-t", String(SECONDS), ...ENCODE, out]);
}

// ---- the checks: size, rate, length, every frame there once, none repeated, no jump ----
const probe = (a: string[]): string => Bun.spawnSync(["ffprobe", "-v", "error", ...a, out]).stdout.toString().trim();
const info = JSON.parse(probe(["-count_frames", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate,nb_read_frames:format=duration", "-of", "json"])) as
  { streams: [{ width: number; height: number; r_frame_rate: string; nb_read_frames: string }]; format: { duration: string } };
const v = info.streams[0];
const stamps = probe(["-select_streams", "v:0", "-show_entries", "frame=pts_time", "-of", "csv=p=0"]).split("\n").map(Number);
const uneven = stamps.slice(1).filter((t, i) => Math.abs(t - stamps[i]! - 1 / FPS) > 0.0005).length;
// How much each frame differs from the one before it; the grain is blurred out first, or it would hide a repeat.
const log = await ffmpeg(["-i", out, "-vf", "gblur=sigma=2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"]);
const diffs = [...log.matchAll(/YAVG=([\d.]+)/gu)].map((m) => Number(m[1])).slice(1);
const still = diffs.filter((d) => d < 0.01).length, jumps = diffs.filter((d) => d > 12).length;
const contact = out.replace(/\.mp4$/u, ".contact.jpg");
await ffmpeg(["-i", out, "-vf", "fps=2,scale=480:-1,tile=5x3:padding=6:margin=6", "-frames:v", "1", "-q:v", "3", contact]);

const ok = v.width === W && v.height === H && v.r_frame_rate === "30/1" && Number(v.nb_read_frames) === FRAMES
  && repeats.length === 0 && uneven === 0 && still === 0 && jumps === 0;
console.log(JSON.stringify({
  file: out, work, size: `${v.width}x${v.height}`, fps: v.r_frame_rate, duration: Number(info.format.duration), frames: Number(v.nb_read_frames),
  expected: FRAMES, audio: probe(["-select_streams", "a", "-show_entries", "stream=codec_name,sample_rate,channels", "-of", "csv=p=0"]),
  ...(spoken === undefined ? {} : { line: said, nameAt: spoken.titleAt, lufs: lufsOf("ffmpeg", out) }),
  identicalDrawnFrames: repeats, unevenTimeStamps: uneven, nearRepeats: still, jumps, contact, ok,
}, null, 2));
process.exit(ok ? 0 : 1);
