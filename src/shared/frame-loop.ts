/**
 * Seek, screenshot, repeat: the whole of a browser render.
 *
 * The browser sits behind `FrameSource` and ffmpeg behind `FrameSink`, so the part
 * that decides WHICH moments become frames is a pure loop with unit tests, and
 * neither a Chromium nor a GPU is needed to check it. That matters because this is
 * where determinism is won or lost: a video is a function of timeline time, and
 * frame n must be the page at exactly n/fps seconds however long the screenshot
 * took.
 */
export interface FrameSource {
  /** Move the paused timeline to this moment. */
  seek(seconds: number): Promise<void>;
  /** The page as it stands now. */
  shot(): Promise<Uint8Array>;
}

export interface FrameSink {
  write(bytes: Uint8Array): Promise<void>;
  end(): Promise<void>;
}

export interface FrameLoopOptions {
  readonly source: FrameSource;
  readonly sink: FrameSink;
  readonly durationMs: number;
  readonly fps: number;
  readonly onProgress?: (frame: number, total: number) => void;
  readonly signal?: AbortSignal;
}

export async function renderFrames(opts: FrameLoopOptions): Promise<number> {
  const { source, sink, durationMs, fps } = opts;
  // Frame n covers [n/fps, (n+1)/fps), so a 1000ms video at 30fps is 30 frames and
  // the last one is seeked to 29/30 — never to the duration itself, which would
  // render one frame of whatever comes after the video.
  const total = Math.ceil((durationMs / 1000) * fps);

  for (let frame = 0; frame < total; frame++) {
    if (opts.signal?.aborted === true) break;
    await source.seek(frame / fps);
    await sink.write(await source.shot());
    opts.onProgress?.(frame + 1, total);
  }

  // ffmpeg writes nothing until its input ends.
  await sink.end();
  return total;
}
