import { useState } from "react";
import { Clapperboard, Loader2, Scissors } from "lucide-react";
import { EpisodeScene } from "@/components/episode-scene";
import type { EpisodeSceneView } from "@/lib/episode-types";
import { useEpisode } from "@/lib/use-episode";
import { cn } from "@/lib/utils";

const time = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const CARD = "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm disabled:opacity-50";
const COLOUR = { made: "border-success/60 bg-success/5", failed: "border-destructive bg-destructive/10", changed: "border-border", "not made": "border-border" } as const;

const status = (s: EpisodeSceneView): string => {
  if (s.making) return "being made";
  const [stops, wrong] = [s.problems.filter((p) => p.level === "stop").length, s.film?.findings.filter((f) => f.level === "wrong").length ?? 0];
  return [s.state === "changed" ? "changed since it was made" : s.state, ...(s.film === undefined ? [] : [time(s.film.durationMs)]), ...(stops === 0 ? [] : [`${stops} to put right first`]), ...(wrong === 0 ? [] : [`${wrong} wrong in the film`])].join(" · ");
};

/** An episode as steps (ADR 0056): each scene, then the join. A scene opens on its shots; the chat can do all of it too. */
export function EpisodePanel({ version }: { version: number }) {
  const { all, view, error, busy, pick, change, make, join } = useEpisode(version);
  const [open, setOpen] = useState<number>();
  if (all?.length === 0) return <p className="px-4 py-6 text-sm text-muted-foreground">No episode yet. In the chat: “new episode my-episode in vikram-betaal”, with its plan under it.</p>;
  if (view === undefined) return error === undefined ? null : <p role="alert" className="px-4 py-6 text-sm text-destructive">{error}</p>;
  const made = view.scenes.filter((s) => s.state === "made").length;
  const wrong = view.scenes.some((s) => s.film?.findings.some((f) => f.level === "wrong"));
  return (
    <div className="h-full overflow-y-auto px-4 py-3">
      {all !== undefined && all.length > 1 && (
        <select aria-label="Episode" className="mb-2 h-8 w-full rounded-md border border-border bg-card px-2 text-xs" value={view.id} onChange={(e) => pick(e.target.value)}>
          {all.map((e) => <option key={e.id} value={e.id}>{e.title} ({e.id})</option>)}
        </select>
      )}
      <p className="mb-2 text-xs text-muted-foreground">{view.title} · {made} of {view.scenes.length} scenes made</p>
      {error !== undefined && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}
      <ol aria-label="episode" className="mx-auto max-w-md">
        {view.scenes.map((s) => (
          <li key={s.n}>
            <button type="button" aria-expanded={open === s.n} onClick={() => setOpen(open === s.n ? undefined : s.n)} className={cn(CARD, s.making ? "border-running bg-running/10" : COLOUR[s.state])}>
              {s.making ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Clapperboard className="h-4 w-4 shrink-0" />}
              <span className="min-w-0"><span className="block truncate">Scene {s.n} · {s.name}</span> <span className="block text-xs text-muted-foreground">{status(s)}</span></span>
            </button>
            {open === s.n && <EpisodeScene view={view} scene={s} busy={busy} onChange={(op) => void change(op)} onMake={(yes) => make(s.n, yes)} />}
            <span aria-hidden className="mx-auto block h-3 w-px bg-border" />
          </li>
        ))}
        <li>
          <button type="button" disabled={busy || made < view.scenes.length || made === 0} onClick={() => void join(wrong)} className={cn(CARD, view.joining ? "border-running bg-running/10" : view.joined === undefined ? "border-border" : COLOUR.made)}>
            {view.joining ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Scissors className="h-4 w-4 shrink-0" />}
            <span><span className="block">{wrong ? "Join anyway" : "Join the episode"}</span> <span className="block text-xs text-muted-foreground">
              {view.joining ? "joining" : view.joinError ?? (view.joined === undefined ? "hook, intro, title card, scenes, end screen" : `last joined: ${time(view.joined.durationMs)}, ${view.joined.lufs.toFixed(1)} LUFS`)}</span></span>
          </button>
        </li>
      </ol>
      {view.joined !== undefined && !view.joining && (
        <div className="mx-auto mt-3 max-w-md space-y-2">
          <video controls preload="metadata" src={`/api/file?path=${encodeURIComponent(view.joined.videoPath)}`} className="w-full rounded-md" />
          <ul className="text-xs text-muted-foreground">{view.joined.parts.map((p) => <li key={`${p.atMs} ${p.name}`}>{time(p.atMs)} {p.name}</li>)}{view.joined.findings.map((f) => <li key={f} className="text-destructive">{f}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
