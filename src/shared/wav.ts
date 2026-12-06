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
