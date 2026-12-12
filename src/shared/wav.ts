/** Minimal RIFF/PCM writer. Mock TTS needs a real, probe-able audio file, not a stub. */
export interface WavSpec {
  readonly durationMs: number;
  readonly sampleRate: number;
  readonly channels: number;
}

export function silentWav({ durationMs, sampleRate, channels }: WavSpec): Uint8Array {
  const bitsPerSample = 16;
  const bytesPerFrame = (bitsPerSample / 8) * channels;
  const frames = Math.max(1, Math.round((durationMs / 1000) * sampleRate));
  const dataBytes = frames * bytesPerFrame;

  const buf = Buffer.alloc(44 + dataBytes); // samples stay zero: silence
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);                       // PCM header size
  buf.writeUInt16LE(1, 20);                        // format: PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * bytesPerFrame, 28); // byte rate
  buf.writeUInt16LE(bytesPerFrame, 32);            // block align
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);
  return new Uint8Array(buf);
}

/** 16-bit mono PCM from samples in [-1, 1]: a fixture or a corpus clip that is a real file. */
export function pcmWav(pcm: Float32Array, sampleRate: number): Uint8Array {
  const out = Buffer.from(silentWav({ durationMs: (pcm.length / sampleRate) * 1000, sampleRate, channels: 1 }));
  for (let i = 0; i < pcm.length && 44 + 2 * i + 1 < out.length; i++) {
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i]!)) * 32767), 44 + 2 * i);
  }
  return new Uint8Array(out);
}

/**
 * Any audio file as mono float samples, decoded by ffmpeg: whatever a TTS wrote
 * (16-bit, float, 24 or 44.1 kHz) arrives as one shape.
 */
export async function readMonoPcm(ffmpeg: string, path: string, sampleRate: number): Promise<Float32Array> {
  const proc = Bun.spawn([ffmpeg, "-v", "error", "-nostdin", "-i", path, "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "-"],
    { stdout: "pipe", stderr: "pipe" });
  const [bytes, err, code] = await Promise.all([new Response(proc.stdout).arrayBuffer(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`ffmpeg could not decode ${path}: ${err.trim()}`);
  return new Float32Array(bytes);
}
