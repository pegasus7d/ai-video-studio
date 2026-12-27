import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { addOpening, openingOf } from "@shared/opening.ts";
import { loadSeries } from "@shared/series.ts";
import { probeFile } from "@shared/video-probe.ts";

const BIBLE = (intro: string) => `id: s\nstyle: painted\n${intro}characters: {}\nplaces: {}\n`;

function folder() {
  const root = mkdtempSync(join(tmpdir(), "opening-"));
  mkdirSync(join(root, "series", "s"), { recursive: true });
  mkdirSync(join(root, "film"));
  return root;
}
const ctxOf = (root: string, series: string | undefined, fixtureDir = join(root, "film")) => ({
  artifactsDir: join(root, "artifacts"), request: { fixtureDir } as never,
  paramsFor: (id: string) => (id === "ollama/h3-dialogue" && series !== undefined ? { series } : {}),
});

describe("a series' intro (ADR 0052)", () => {
  test("a bible names its intro, and a missing file is refused in words", () => {
    const root = folder();
    writeFileSync(join(root, "series/s/series.yaml"), BIBLE("intro: intro.mp4\n"));
    expect(() => loadSeries("s", join(root, "series"))).toThrow("names an intro that is not there: intro.mp4");
    writeFileSync(join(root, "series/s/intro.mp4"), "one");
    expect(loadSeries("s", join(root, "series")).intro).toBe(join(root, "series/s/intro.mp4"));
  });

  test("the intro never changes what the shots are planned from: a new intro repaints nothing", () => {
    const root = folder();
    writeFileSync(join(root, "series/s/series.yaml"), BIBLE(""));
    const before = loadSeries("s", join(root, "series")).hash;
    writeFileSync(join(root, "series/s/series.yaml"), BIBLE("intro: intro.mp4\n"));
    writeFileSync(join(root, "series/s/intro.mp4"), "one");
    expect(loadSeries("s", join(root, "series")).hash).toBe(before);
    writeFileSync(join(root, "series/s/intro.mp4"), "another");
    expect(loadSeries("s", join(root, "series")).hash).toBe(before);
  });

  test("a film with no series, or a series with no intro, opens with nothing", async () => {
    const root = folder();
    writeFileSync(join(root, "series/s/series.yaml"), BIBLE(""));
    expect(await openingOf(ctxOf(root, undefined), join(root, "series"))).toBeUndefined();
    expect(await openingOf(ctxOf(root, "s"), join(root, "series"))).toBeUndefined();
  });

  test("the film's folder gives the hook and the title card; the clips are kept by content", async () => {
    const root = folder();
    writeFileSync(join(root, "series/s/series.yaml"), BIBLE("intro: intro.mp4\n"));
    writeFileSync(join(root, "series/s/intro.mp4"), "one");
    const bare = await openingOf(ctxOf(root, "s"), join(root, "series"));
    expect(bare).toEqual({ intro: expect.stringContaining(join(root, "artifacts/refs/")), hookMs: 0 });

    writeFileSync(join(root, "film/hook.txt"), "2.5\n");
    writeFileSync(join(root, "film/title-card.mp4"), "card");
    const full = await openingOf(ctxOf(root, "s"), join(root, "series"));
    expect(full?.hookMs).toBe(2500);
    expect(full?.intro).toBe(bare!.intro);
    expect(full?.card).toContain(join(root, "artifacts/refs/"));

    // The same intro again is the same file: a redo joins the one that is there and makes none.
    expect((await openingOf(ctxOf(root, "s"), join(root, "series")))?.intro).toBe(bare!.intro);
    writeFileSync(join(root, "series/s/intro.mp4"), "a new intro");
    expect((await openingOf(ctxOf(root, "s"), join(root, "series")))?.intro).not.toBe(bare!.intro);

    writeFileSync(join(root, "film/hook.txt"), "soon");
    await expect(openingOf(ctxOf(root, "s"), join(root, "series"))).rejects.toThrow("a number of seconds");
  });

  test("the film is joined hook → intro → title card → story, at the story's size, with every part's sound", async () => {
    const root = folder(), ffmpeg = (await resolveFfmpeg()).path;
    const clip = (name: string, colour: string, seconds: number, size: string, sound: boolean) => runOrThrow(ffmpeg, [
      "-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${colour}:s=${size}:r=30:d=${seconds}`,
      ...(sound ? ["-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`] : []),
      "-c:v", "libx264", "-pix_fmt", "yuv420p", ...(sound ? ["-c:a", "aac"] : []), join(root, name)]);
    await clip("story.mp4", "red", 4, "320x180", true);
    await clip("intro.mp4", "blue", 1, "640x360", true);   // another size, as a real intro is
    await clip("card.mp4", "lime", 1, "320x180", false);   // and a card with no sound of its own

    const story = join(root, "story.mp4"), canvas = { width: 320, height: 180, fps: 30 };
    expect(await addOpening(ffmpeg, story, undefined, canvas)).toBe(0);
    const added = await addOpening(ffmpeg, story, { intro: join(root, "intro.mp4"), card: join(root, "card.mp4"), hookMs: 1000 }, canvas);
    expect(added).toBe(2000);

    const film = await probeFile(story);
    expect([film.width, film.height, film.hasAudio]).toEqual([320, 180, true]);
    expect(Math.abs(film.durationMs - 6000)).toBeLessThan(120);
    const colourAt = async (t: number) => {
      const px = Bun.spawnSync([ffmpeg, "-v", "error", "-ss", String(t), "-i", story, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).stdout;
      const [r, g, b] = [px[0]!, px[1]!, px[2]!];
      return r > 150 && g < 90 && b < 90 ? "red" : b > 150 && r < 90 ? "blue" : g > 150 && r < 90 ? "lime" : `${r},${g},${b}`;
    };
    expect([await colourAt(0.5), await colourAt(1.5), await colourAt(2.5), await colourAt(3.5), await colourAt(5.5)]).toEqual(["red", "blue", "lime", "red", "red"]);

    await expect(addOpening(ffmpeg, story, { intro: join(root, "intro.mp4"), hookMs: 60_000 }, canvas)).rejects.toThrow("shorten hook.txt");
  }, 60_000);
});
