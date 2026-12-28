import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { ShortCard } from "@/components/short-card";
import { Button } from "@/components/ui/button";
import { askStudio, why } from "@/lib/ask-studio";
import type { ShortsView } from "@/lib/channel-types";

const EVERY_MS = 2000;

/** The Shorts of one episode (ADR 0057), at `#/episodes/<id>/shorts`. */
export function ShortsPage({ id }: { id: string }) {
  const [view, setView] = useState<ShortsView>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  const base = `episodes-made/${encodeURIComponent(id)}/shorts`;
  const ask = useCallback((path: string, body?: unknown) => askStudio<ShortsView>(path, body).then((v) => { setView(v); setError(undefined); }, (e: unknown) => setError(why(e))), []);
  useEffect(() => { void ask(base); }, [ask, base]);
  const busy = view?.job !== undefined && view.job.error === undefined;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void ask(base), EVERY_MS);
    // It has just ended: the videos are asked for again, not taken from the browser's memory.
    return () => { clearInterval(timer); setVersion((n) => n + 1); };
  }, [busy, ask, base]);
  return (
    <main className="mx-auto max-w-5xl px-6 pb-24 pt-8">
      <a href="#/channel" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" /> Channel</a>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Shorts</h1>
      <p className="mt-1 text-xs text-muted-foreground">{view?.title ?? id}</p>
      {error !== undefined && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {view?.job?.error !== undefined && <p role="alert" className="mt-3 text-sm text-destructive">{view.job.error}</p>}
      {view !== undefined && (
        <>
          <div className="my-5 flex items-center gap-3">
            {view.shorts.length === 0
              ? <Button size="sm" disabled={busy} onClick={() => void ask(`${base}/plan`, {})}>Choose three moments</Button>
              : <Button size="sm" disabled={busy} onClick={() => void ask(`${base}/make`, {})}>Make all three</Button>}
            {busy && <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {view.job!.doing}</span>}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {view.shorts.map((s) => <ShortCard key={`${s.id} ${s.title} ${s.end} ${JSON.stringify(s.parts)}`} episode={view.id} short={s} busy={busy} version={version} onSave={(c) => void ask(`${base}/${s.id}`, c)} onMake={() => void ask(`${base}/make`, { short: s.id })} />)}
          </div>
        </>
      )}
    </main>
  );
}
