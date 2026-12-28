import { useState } from "react";
import { Button } from "@/components/ui/button";
import { readTime, sayTime } from "@/lib/ask-studio";
import type { ShortView } from "@/lib/channel-types";

const NAME = { hook: "The hook", riddle: "The riddle, without its answer", funny: "The funny one" } as const;
const FIELD = "rounded-md border border-border bg-card px-2 py-1 text-xs";
const textOf = (s: ShortView) => ({ title: s.title, end: s.end, parts: s.parts.map((p) => ({ from: sayTime(p.from), to: sayTime(p.to) })) });

/** One Short: the video, where it is cut from, its words, and what was measured. */
export function ShortCard({ episode, short: s, busy, version, onSave, onMake }: {
  episode: string; short: ShortView; busy: boolean; /** Grows when a video may have changed. */ version: number;
  onSave: (change: { title: string; end: string; parts: Array<{ from: number; to: number }> }) => void; onMake: () => void;
}) {
  const [f, setF] = useState(() => textOf(s));
  const parts = f.parts.map((p) => ({ from: readTime(p.from), to: readTime(p.to) }));
  const good = parts.every((p) => p.from !== undefined && p.to !== undefined && p.to > p.from) && f.title.trim() !== "" && f.end.trim() !== "";
  const changed = JSON.stringify(f) !== JSON.stringify(textOf(s)), src = `/api/episodes-made/${encodeURIComponent(episode)}/shorts/${s.id}`;
  const time = (i: number, key: "from" | "to", label: string) => (
    <input aria-label={`${NAME[s.id]}: ${label}${f.parts.length > 1 ? ` of part ${i + 1}` : ""}`} className={`${FIELD} w-16`} value={f.parts[i]![key]}
           onChange={(e) => setF({ ...f, parts: f.parts.map((p, k) => (k === i ? { ...p, [key]: e.target.value } : p)) })} />
  );
  return (
    <section aria-label={NAME[s.id]} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-medium">{NAME[s.id]} <span className="font-normal text-muted-foreground">· {s.seconds.toFixed(0)} s</span></h2>
      {s.made === undefined
        ? <div className="grid aspect-[9/16] place-items-center rounded-md bg-muted text-xs text-muted-foreground">Not made yet</div>
        : <video key={version} controls preload="metadata" src={`${src}/video?v=${version}`} className="aspect-[9/16] w-full rounded-md bg-black" />}
      {s.made !== undefined && (
        <p className="text-xs text-muted-foreground">{s.made.seconds.toFixed(1)} s, {s.made.lufs.toFixed(1)} LUFS, a face in {s.made.faces.kept} of {s.made.faces.of} seconds · <a className="underline" href={`${src}/sheet?v=${version}`} target="_blank" rel="noreferrer">every second</a></p>
      )}
      {s.made?.problems.map((p) => <p key={p} role="alert" className="text-xs text-destructive">{p}</p>)}
      {s.note !== undefined && <p role="note" className="text-xs text-destructive">{s.note}</p>}
      <div className="space-y-1.5 text-xs">{f.parts.map((_p, i) => <div key={i} className="flex items-center gap-1.5">{time(i, "from", "from")} to {time(i, "to", "to")}</div>)}</div>
      <label className="text-xs text-muted-foreground">Title on the picture
        <textarea aria-label={`${NAME[s.id]}: title`} rows={2} className={`${FIELD} mt-1 w-full text-foreground`} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="text-xs text-muted-foreground">End card
        <textarea aria-label={`${NAME[s.id]}: end card`} rows={2} className={`${FIELD} mt-1 w-full text-foreground`} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
      <div className="mt-auto flex gap-2">
        {changed && <Button size="sm" variant="outline" disabled={!good || busy} onClick={() => onSave({ title: f.title, end: f.end, parts: parts as Array<{ from: number; to: number }> })}>Save</Button>}
        <Button size="sm" disabled={busy || changed} title={changed ? "Save first" : undefined} onClick={onMake}>{s.made === undefined ? "Make" : "Make again"}</Button>
      </div>
    </section>
  );
}
