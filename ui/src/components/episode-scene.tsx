import { useState } from "react";
import { Card } from "@/components/ui/card";
import type { EpisodeSceneView, EpisodeShotView, EpisodeView } from "@/lib/episode-types";
import { cn } from "@/lib/utils";

const FIELD = "h-8 rounded-md border border-border bg-card px-2 text-xs";
const KIND = { TALK: "speaks", ACT: "moves", STILL: "still" } as const;
type Change = (op: Record<string, unknown>) => void;

/** One scene, open: what is wrong with its plan, its film when there is one, and its shots to change. */
export function EpisodeScene({ view, scene, onChange, onMake, busy }: {
  view: EpisodeView; scene: EpisodeSceneView; onChange: Change; onMake: (confirmed: boolean) => Promise<string | undefined>; busy: boolean;
}) {
  const [ask, setAsk] = useState<string>();
  const make = async (confirmed: boolean) => { setAsk(undefined); setAsk(await onMake(confirmed)); };
  const said = [...scene.problems.map((p) => p.what), ...(scene.film?.findings ?? []).map((f) => `${(f.atMs / 1000).toFixed(1)} s: ${f.what}`)];
  return (
    <div className="space-y-2 px-1 pb-3 pt-2">
      <p className="text-xs text-muted-foreground">{[scene.place, scene.mood].filter(Boolean).join(" · ")}</p>
      {scene.film !== undefined && <video controls preload="metadata" src={`/api/file?path=${encodeURIComponent(scene.film.videoPath)}`} className="w-full rounded-md" />}
      {said.length > 0 && <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">{said.map((s) => <li key={s}>{s}</li>)}</ul>}
      {scene.shots.map((s) => <Shot key={`${s.id} ${s.line ?? ""}`} shot={s} scene={scene.n} view={view} onChange={onChange} />)}
      {ask !== undefined ? (
        <Card className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
          <span>{ask}</span>
          <button type="button" onClick={() => void make(true)} className="h-8 shrink-0 rounded-md bg-primary px-3 text-primary-foreground">Yes, make it</button>
        </Card>
      ) : scene.state !== "made" && (
        <button type="button" disabled={busy} onClick={() => void make(false)} title={scene.cost} className="h-8 w-full rounded-md bg-primary px-3 text-xs text-primary-foreground disabled:opacity-40">
          Make scene {scene.n}
        </button>
      )}
    </div>
  );
}

function Shot({ shot, scene, view, onChange }: { shot: EpisodeShotView; scene: number; view: EpisodeView; onChange: Change }) {
  const [line, setLine] = useState(shot.line ?? "");
  const set = (changes: Record<string, unknown>) => onChange({ op: "shot", scene, shot: shot.id, set: changes });
  const picture = view.pictures[shot.picture];
  return (
    <Card className="flex gap-2.5 px-2.5 py-2">
      <div className="w-20 shrink-0 space-y-1">
        {picture === undefined
          ? <span className="flex h-12 items-center justify-center rounded-md border border-dashed border-destructive text-[10px] text-destructive">no picture</span>
          : <img src={`/api/episodes/${view.id}/pictures/${encodeURIComponent(shot.picture)}?v=${picture.hash}`} alt={shot.picture} loading="lazy" className="h-12 w-full rounded-md object-cover" />}
        {picture !== undefined && !picture.approved && (
          <button type="button" aria-label={`Approve ${shot.picture}`} title="You compared it with the approved close-ups"
                  onClick={() => onChange({ op: "approve", picture: shot.picture, hash: picture.hash })} className="w-full rounded-md border border-border text-[10px] hover:border-primary/60">Approve</button>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="truncate text-xs text-muted-foreground" title={shot.moves}>{shot.id} · {KIND[shot.kind]} · {shot.moves}</p>
        {shot.line !== undefined && (
          <>
            <input aria-label={`Line of shot ${shot.id}`} maxLength={600} className={cn(FIELD, "w-full")} value={line} onChange={(e) => setLine(e.target.value)}
                   onBlur={() => { if (line.trim() !== "" && line.trim() !== shot.line) set({ line: line.trim() }); }} />
            <div className="flex gap-1.5">
              <select aria-label={`Voice of shot ${shot.id}`} className={cn(FIELD, "min-w-0 flex-1")} value={shot.voice} onChange={(e) => set({ voice: e.target.value })}>
                {view.voices.map((v) => <option key={v.id} value={v.id}>{v.name} — {v.says}</option>)}
              </select>
              <select aria-label={`Feeling of shot ${shot.id}`} className={FIELD} value={shot.emotion ?? ""} onChange={(e) => set(e.target.value === "" ? { emotion: null, intensity: null } : { emotion: e.target.value })}>
                <option value="">plain</option>
                {view.emotions.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>
            <input aria-label={`Key words of shot ${shot.id}`} placeholder="key words that must be heard" defaultValue={shot.keys.join(", ")} maxLength={200} className={cn(FIELD, "w-full")}
                   onBlur={(e) => { const keys = e.target.value.split(",").map((k) => k.trim()).filter(Boolean); if (keys.join() !== shot.keys.join()) set({ keys }); }} />
          </>
        )}
        {shot.kind !== "STILL" && <button type="button" aria-label={`Paint shot ${shot.id} again`} onClick={() => set({ take: (shot.take ?? 1) + 1 })} className="text-[10px] text-muted-foreground underline hover:text-foreground">paint it again{shot.take === undefined ? "" : ` (take ${shot.take})`}</button>}
      </div>
    </Card>
  );
}
