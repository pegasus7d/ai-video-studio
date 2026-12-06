import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Frame } from "@/lib/use-frames";

/**
 * The frames as they land. This is the part worth watching: a 14-shot render fills
 * this grid over ten minutes, one tile at a time.
 *
 * Placeholders for the shots still to come are shimmering, not blank — a static grey
 * box reads as a failure, a moving one reads as work in progress.
 */
export function FrameGrid({ frames, expected }: { frames: Frame[]; expected: number }) {
  const pending = Math.max(0, expected - frames.length);
  if (frames.length === 0 && pending === 0) return null;

  return (
    <section className="mt-8">
      <header className="mb-3 flex items-baseline gap-2">
        <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" />
        <h2 className="text-sm font-semibold tracking-tight">Frames</h2>
        <span className="mono text-xs text-muted-foreground">
          {frames.length}{expected > 0 ? ` / ${expected}` : ""}
        </span>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {frames.map((frame, i) => (
          <a
            key={frame.path}
            href={`/api/file?path=${encodeURIComponent(frame.path)}`}
            target="_blank"
            rel="noreferrer"
            className={cn(
              "animate-tile group relative block aspect-video overflow-hidden rounded-xl",
              "border border-border bg-card ring-0 transition hover:ring-2 hover:ring-primary/60",
            )}
            style={{ animationDelay: `${Math.min(i, 8) * 28}ms` }}
          >
            <img
              src={`/api/file?path=${encodeURIComponent(frame.path)}`}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
            />
            {frame.reused && (
              <span className="mono absolute left-1.5 top-1.5 rounded bg-background/75 px-1.5 py-0.5 text-[10px] text-muted-foreground backdrop-blur">
                reused
              </span>
            )}
          </a>
        ))}
        {Array.from({ length: pending }, (_, i) => (
          <div key={`p${i}`} className="shimmer aspect-video rounded-xl border border-border" />
        ))}
      </div>
    </section>
  );
}
