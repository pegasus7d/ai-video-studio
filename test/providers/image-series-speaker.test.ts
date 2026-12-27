import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import provider from "@providers/image/series-speaker.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/** series/speaker: whoever talks, cut from their sheet and put in the place, for a talking film that no video model paints. */
const dir = mkdtempSync(join(tmpdir(), "speaker-"));
const [W, H] = [480, 270];
const series = "series/juno-and-pim";
const run = async (input: object, seed = 0) => {
  const ctx = { artifactPath: (_s: string, u: string, h: string, ext: string) => join(dir, "image", `${u}-${h}.${ext}`), report: () => {} } as never;
  const unit = { unitId: "image-0000", inputHash: Bun.hash(JSON.stringify([input, seed])).toString(16), seed, input: { prompt: "p", width: W, height: H, ...input } };
  for await (const r of provider.run([unit] as never, provider.params.parse({}), ctx)) return r;
  throw new Error("nothing came back");
};
const shot = (picture: string, faces: string) => ({ still: `${series}/play-park.jpg`, speaker: { picture: `${series}/${picture}.jpg`, faces } });
/** Where on the picture (0 left, 1 right) the pixels of a colour are, and how many there are. */
const where = async (path: string, is: (r: number, g: number, b: number) => boolean) => {
  const { path: ffmpeg } = await resolveFfmpeg();
  const raw = `${path}.rgb`;
  await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", raw]);
  const px = new Uint8Array(await Bun.file(raw).arrayBuffer());
  const xs: number[] = [];
  for (let i = 0; i < px.length; i += 3) if (is(px[i]!, px[i + 1]!, px[i + 2]!)) xs.push((i / 3) % W);
  return { n: xs.length, x: xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length) / W };
};
const turquoise = (r: number, g: number, b: number) => r < 110 && g > 140 && b > 140;
const grey = (r: number, g: number, b: number) => Math.abs(r - 205) < 4 && Math.abs(g - 205) < 4 && Math.abs(b - 205) < 4;

test("the speaker is in the place, on the side they talk from, without the grey of their sheet", async () => {
  const right = await run(shot("juno", "right"));
  const left = await run(shot("juno", "left"));
  if (!right.ok || !left.ok) throw new Error("no picture");
  expect(right.out).toMatchObject({ width: W, height: H });
  const [shirtR, shirtL] = [await where(right.out.imagePath, turquoise), await where(left.out.imagePath, turquoise)];
  expect(shirtR.n).toBeGreaterThan(1000);
  expect(shirtR.x).toBeLessThan(0.45);
  expect(shirtL.x).toBeGreaterThan(0.55);
  expect((await where(right.out.imagePath, grey)).n).toBeLessThan(W * H * 0.005);
});

test("Pim's shot has nobody in turquoise: not Juno, and not the children of the place picture", async () => {
  const r = await run(shot("pim", "left"));
  if (!r.ok) throw new Error(r.error);
  expect((await where(r.out.imagePath, turquoise)).n).toBeLessThan(20);
});

test("a speaker's next shot is framed another way", async () => {
  const [a, b] = [await run(shot("juno", "right"), 0), await run(shot("juno", "right"), 2)];
  if (!a.ok || !b.ok) throw new Error("no picture");
  expect(Buffer.from(await Bun.file(a.out.imagePath).arrayBuffer()).equals(Buffer.from(await Bun.file(b.out.imagePath).arrayBuffer()))).toBe(false);
});

test("a shot that has no speaker is refused by name", async () => {
  expect(JSON.stringify(await run({}))).toContain("series/speaker");
});
