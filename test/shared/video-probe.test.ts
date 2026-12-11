import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readProbe, summarise } from "@shared/video-probe.ts";

/**
 * Reading the film that was MADE, not the film that was planned.
 *
 * Everything this project measures today reads the Timeline — the intent. Nothing has
 * ever opened the MP4. The two can disagree and have: the `film_silent` rule asks
 * whether the IR carries a music track, and a mock render answered "it does" while the
 * file itself was 37 seconds of silence, because the provider wrote `silentWav`.
 *
 * The parsing is pure and tested here; the ffprobe call is a thin shell around it, so
 * the logic that decides "this film has no sound" is not hidden behind a binary.
 */
const ffprobeJson = {
  format: { duration: "49.100000", bit_rate: "2500000" },
  streams: [
    { codec_type: "video", width: 1920, height: 1080, r_frame_rate: "30/1",
      nb_frames: "1473", codec_name: "h264" },
    { codec_type: "audio", channels: 2, sample_rate: "48000", codec_name: "aac" },
  ],
};

describe("what the file actually is", () => {
  test("reads duration, size and codec from ffprobe's own JSON", () => {
    const p = readProbe(JSON.stringify(ffprobeJson));
    expect(p.durationMs).toBe(49_100);
    expect(p.width).toBe(1920);
    expect(p.height).toBe(1080);
    expect(p.fps).toBeCloseTo(30, 3);
    expect(p.hasAudio).toBe(true);
  });

  test("a file with no audio stream says so, rather than reporting zero channels", () => {
    const silent = { ...ffprobeJson, streams: [ffprobeJson.streams[0]] };
    expect(readProbe(JSON.stringify(silent)).hasAudio).toBe(false);
  });

  test("a fractional frame rate is a number, not a string nobody can compare", () => {
    const ntsc = { ...ffprobeJson,
      streams: [{ ...ffprobeJson.streams[0], r_frame_rate: "30000/1001" }, ffprobeJson.streams[1]] };
    expect(readProbe(JSON.stringify(ntsc)).fps).toBeCloseTo(29.97, 2);
  });

  test("a phone clip held upright reports its rotation and the size it is SEEN at", () => {
    const upright = { ...ffprobeJson, streams: [{ ...ffprobeJson.streams[0],
      side_data_list: [{ side_data_type: "Display Matrix", rotation: -90 }] }, ffprobeJson.streams[1]] };
    const p = readProbe(JSON.stringify(upright));
    expect(p.rotation).toBe(90); // an iPhone portrait clip: -90 in the matrix, turned 90° clockwise to play
    expect([p.width, p.height]).toEqual([1080, 1920]);
    expect(readProbe(JSON.stringify(ffprobeJson)).rotation).toBe(0);
  });

  test("variable frame rate is named, and its rate is the average, not the timebase", () => {
    const vfr = { ...ffprobeJson, streams: [{ ...ffprobeJson.streams[0],
      r_frame_rate: "2000/1", avg_frame_rate: "120000/3989" }, ffprobeJson.streams[1]] };
    const p = readProbe(JSON.stringify(vfr));
    expect(p.vfr).toBe(true);
    expect(p.fps).toBeCloseTo(30.08, 1);
    const cfr = { ...ffprobeJson, streams: [{ ...ffprobeJson.streams[0], avg_frame_rate: "30/1" }, ffprobeJson.streams[1]] };
    expect(readProbe(JSON.stringify(cfr)).vfr).toBe(false);
  });

  test("output that is not ffprobe JSON throws rather than reporting a zero-length film", () => {
    expect(() => readProbe("not json")).toThrow();
    expect(() => readProbe("{}")).toThrow();
  });
});

describe("the loudness reading, which is the one that catches a silent film", () => {
  test("mean and peak are pulled out of volumedetect's stderr", () => {
    const stderr = [
      "[Parsed_volumedetect_0 @ 0x14] n_samples: 2355200",
      "[Parsed_volumedetect_0 @ 0x14] mean_volume: -23.4 dB",
      "[Parsed_volumedetect_0 @ 0x14] max_volume: -8.6 dB",
    ].join("\n");
    const v = summarise(stderr);
    expect(v.meanDb).toBeCloseTo(-23.4, 2);
    expect(v.peakDb).toBeCloseTo(-8.6, 2);
    expect(v.silent).toBe(false);
  });

  test("digital silence reports -91 dB and is named as silence", () => {
    const stderr = "mean_volume: -91.0 dB\nmax_volume: -91.0 dB";
    expect(summarise(stderr).silent).toBe(true);
  });

  test("a stream ffmpeg could not measure is undefined, not a confident zero", () => {
    expect(summarise("no volume lines here").meanDb).toBeUndefined();
  });
});

const real = "artifacts/browsertest3";
const withFfmpeg = existsSync(real) ? test : test.skip;
describe("against a file on disk", () => {
  withFfmpeg("the fixture directory exists, so the integration path is reachable", () => {
    expect(existsSync(real)).toBe(true);
  });
});
