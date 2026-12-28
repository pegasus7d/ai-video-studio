import { useCallback, useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { AskFirst } from "@/components/ask-first";
import { askStudio, why } from "@/lib/ask-studio";
import type { PlaylistView } from "@/lib/channel-types";

const FIELD = "h-8 rounded-md border border-border bg-card px-2 text-xs";
const PRIVACY = ["public", "unlisted", "private"] as const;
const idsOf = (text: string): string[] => text.split(/[\s,]+/u).map((t) => /(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/u.exec(t)?.[1] ?? t).filter((t) => t !== "");

export function PlaylistsTab() {
  const [lists, setLists] = useState<PlaylistView[]>();
  const [error, setError] = useState<string>();
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string>();
  const load = useCallback(() => { askStudio<{ playlists: PlaylistView[] }>("youtube/playlists").then((r) => { setLists(r.playlists); setError(undefined); }, (e: unknown) => setError(why(e))); }, []);
  useEffect(load, [load]);
  if (error !== undefined) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (lists === undefined) return null;
  return (
    <div className="space-y-3">
      {lists.map((p) => (
        <section key={p.id} aria-label={p.title} className="rounded-xl border border-border bg-card p-4">
          <button type="button" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? undefined : p.id)} className="flex w-full items-center justify-between gap-3 text-left">
            <span className="text-sm font-medium">{p.title}</span> <span className="shrink-0 text-xs text-muted-foreground">{p.count} videos · {p.privacy}</span>
          </button>
          {open === p.id && <OnePlaylist p={p} onChanged={load} />}
        </section>
      ))}
      <AskFirst label="Make a playlist" path="youtube/playlists" yes="Make it" canSend disabled={name.trim() === ""} body={{ change: { op: "create", title: name.trim() } }} onDone={() => { setName(""); load(); }}>
        <input aria-label="New playlist" placeholder="Name of a new playlist" className={`${FIELD} w-64`} value={name} onChange={(e) => setName(e.target.value)} />
      </AskFirst>
    </div>
  );
}

function OnePlaylist({ p, onChanged }: { p: PlaylistView; onChanged: () => void }) {
  const [was, setWas] = useState<Array<{ id: string; title: string }>>([]);
  const [now, setNow] = useState<Array<{ id: string; title: string }>>([]);
  const [add, setAdd] = useState("");
  const [privacy, setPrivacy] = useState(p.privacy);
  const [error, setError] = useState<string>();
  const load = useCallback(() => { askStudio<{ videos: Array<{ id: string; title: string }> }>(`youtube/playlists/${p.id}`).then((r) => { setWas(r.videos); setNow(r.videos); }, (e: unknown) => setError(why(e))); }, [p.id]);
  useEffect(load, [load]);
  const done = (): void => { setAdd(""); load(); onChanged(); };
  const gone = was.filter((v) => !now.some((n) => n.id === v.id)), moved = gone.length === 0 && now.some((v, i) => v.id !== was[i]?.id);
  const change = (op: string, more: Record<string, unknown>) => ({ change: { op, playlist: p.id, ...more } });
  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      {error !== undefined && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <ol className="space-y-1 text-xs">
        {now.map((v, i) => (
          <li key={v.id} className="flex items-center gap-2">
            <span className="w-5 text-right text-muted-foreground">{i + 1}</span> <span className="min-w-0 flex-1 truncate">{v.title}</span>
            <button type="button" aria-label={`Move ${v.title} up`} disabled={i === 0 || gone.length > 0} onClick={() => setNow(now.map((x, k) => (k === i - 1 ? v : k === i ? now[i - 1]! : x)))} className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"><ArrowUp className="h-3 w-3" /></button>
            <button type="button" aria-label={`Take ${v.title} out`} disabled={moved} onClick={() => setNow(now.filter((x) => x.id !== v.id))} className="rounded px-1 text-muted-foreground hover:text-foreground disabled:opacity-30">Take out</button>
          </li>
        ))}
      </ol>
      {moved && <AskFirst label="Keep this order" path="youtube/playlists" yes="Yes, reorder it" canSend body={change("order", { videos: now.map((v) => v.id) })} onDone={done} />}
      {gone.length > 0 && <AskFirst label={`Take ${gone.length} out`} path="youtube/playlists" yes="Yes, take them out" canSend body={change("remove", { videos: gone.map((v) => v.id) })} onDone={done} />}
      <AskFirst label="Add" path="youtube/playlists" yes="Add them" canSend disabled={idsOf(add).length === 0} body={change("add", { videos: idsOf(add) })} onDone={done}>
        <input aria-label={`Add to ${p.title}`} placeholder="Video links or ids" className={`${FIELD} w-64`} value={add} onChange={(e) => setAdd(e.target.value)} />
      </AskFirst>
      <AskFirst label="Change who sees it" path="youtube/playlists" yes={`Make it ${privacy}`} canSend disabled={privacy === p.privacy} body={change("visibility", { privacy })} onDone={done}>
        <select aria-label={`Who sees ${p.title}`} className={FIELD} value={privacy} onChange={(e) => setPrivacy(e.target.value as typeof privacy)}>{PRIVACY.map((x) => <option key={x}>{x}</option>)}</select>
      </AskFirst>
    </div>
  );
}
