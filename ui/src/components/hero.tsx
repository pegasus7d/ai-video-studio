import { useState } from "react";
import { Loader2, Square } from "lucide-react";
import type { RunView } from "@/lib/types";
import { cn } from "@/lib/utils";

const VIDEO = /\.(mp4|mov|webm|m4v)$/iu;

/**
 * The result, at the top, at full width. While there is no result yet the space is
 * held open rather than collapsed — a layout that jumps when the render lands reads
 * as a page that was not expecting to succeed.
 */
export function Hero({ run, poster }: { run: RunView; poster?: string }) {
  const [stopping, setStopping] = useState(false);
  const video = run.outputs.find((p) => VIDEO.test(p));

  if (video !== undefined) {
    return (
      <video
        controls
        autoPlay
        // The film's own shape: a 9:16 short stands upright, capped so it fits the screen.
        className="animate-tile mx-auto block max-h-[80vh] max-w-full rounded-2xl border border-border bg-black shadow-2xl shadow-black/60"
        src={`/api/file?path=${encodeURIComponent(video)}`}
      />
    );
  }

  const done = run.status !== "running";
  return (
    <div className={cn(
      "relative flex aspect-video w-full items-center justify-center overflow-hidden",
      "rounded-2xl border border-border bg-card",
    )}>
      {/* The newest frame, heavily blurred, as a backdrop — the render previewing
          itself, and a far better placeholder than a grey rectangle. */}
      {poster !== undefined && (
        <img
          src={`/api/file?path=${encodeURIComponent(poster)}`}
          alt=""
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
        />
      )}
      <div className="relative flex flex-col items-center gap-2.5 text-center">
        {!done && <Loader2 className="h-5 w-5 animate-spin text-primary-ink" />}
        <p className="text-sm font-medium">
          {done
            ? run.status === "failed" ? "This run did not finish" : "No video from this run"
            : "Rendering"}
        </p>
        <p className="mono text-xs text-muted-foreground">
          {done
            ? run.status === "failed" ? "what went wrong is below" : "the profile may route render at none"
            : run.stages.find((s) => s.status === "running")?.notes.at(-1)
              ?? (run.stages.some((s) => s.status !== "pending") ? "starting" : "starting: this can take a minute when the Mac is busy")}
        </p>
        {/* Stops the render and every model under it; the run then reads as ended. */}
        {!done && (
          <button
            onClick={() => { setStopping(true); void fetch(`/api/runs/${run.runId}/stop`, { method: "POST" }); }}
            disabled={stopping}
            className="mt-1 flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-3 py-1
                       text-xs text-muted-foreground transition hover:border-destructive/60 hover:text-destructive
                       disabled:opacity-50"
          >
            <Square className="h-3 w-3" /> {stopping ? "Stopping…" : "Stop"}
          </button>
        )}
      </div>
    </div>
  );
}
