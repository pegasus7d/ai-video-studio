import { useEffect, useState } from "react";

export interface Frame {
  path: string;
  reused: boolean;
}

/**
 * The images a run has produced so far.
 *
 * Polled rather than pushed: a frame's PATH is known only once the manifest row is
 * written, and RunEvent carries unit ids, not paths. Widening the event to carry
 * artifact paths would couple the pipeline's event type to a gallery, so the gallery
 * asks instead. Every four seconds against a run where each image takes sixty-five is
 * cheap, and it stops when the run does.
 */
export function useFrames(runId: string | undefined, active: boolean): Frame[] {
  const [frames, setFrames] = useState<Frame[]>([]);

  useEffect(() => {
    if (runId === undefined) {
      setFrames([]);
      return;
    }
    let live = true;
    const load = async (): Promise<void> => {
      const res = await fetch(`/api/runs/${runId}/frames`).catch(() => undefined);
      if (res === undefined || !live) return;
      const body = await res.json().catch(() => undefined) as { frames?: Frame[] } | undefined;
      if (live && body?.frames !== undefined) setFrames(body.frames);
    };
    void load();
    if (!active) return () => { live = false; };
    const id = setInterval(() => void load(), 4000);
    return () => { live = false; clearInterval(id); };
  }, [runId, active]);

  return frames;
}
