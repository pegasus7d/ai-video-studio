import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { PlaylistsTab } from "@/components/playlists-tab";
import { StatsTab } from "@/components/stats-tab";
import { TidyTab } from "@/components/tidy-tab";
import { UploadTab } from "@/components/upload-tab";
import { askStudio, why } from "@/lib/ask-studio";
import type { ChannelView } from "@/lib/channel-types";
import { cn } from "@/lib/utils";

const TABS = ["Upload", "Playlists", "Tidy", "Stats"] as const;
/** How often an upload that is going is asked after. */
const EVERY_MS = 3000;
const MODE = {
  "signed-in": "Signed in. Every change is shown first, and sent when you say yes.",
  "signed-out": "Nobody is signed in: you can see what an upload would do, and nothing can be sent. In a terminal: avs youtube signin",
  mock: "A made-up channel, for trying things. Nothing goes to YouTube.",
} as const;

/** The YouTube channel (ADR 0057), at `#/channel`. */
export function ChannelPage() {
  const [view, setView] = useState<ChannelView>();
  const [error, setError] = useState<string>();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Upload");
  const load = useCallback(() => { askStudio<ChannelView>("youtube").then((v) => { setView(v); setError(undefined); }, (e: unknown) => setError(why(e))); }, []);
  useEffect(load, [load]);
  const going = view?.upload?.state === "going";
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, [going, load]);
  const episodes = [...new Set(view?.packs.map((p) => p.episode) ?? [])];
  return (
    <main className="mx-auto max-w-4xl px-6 pb-24 pt-8">
      <a href="#/" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" /> Studio</a>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{view?.channel ?? "Channel"}</h1>
      {view !== undefined && <p className="mt-1 text-xs text-muted-foreground">{MODE[view.mode]}</p>}
      {error !== undefined && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {view !== undefined && (
        <>
          <nav className="my-5 flex gap-1 border-b border-border pb-2">
            {TABS.map((t) => <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)} className={cn("rounded-md px-3 py-1 text-sm", t === tab ? "bg-muted text-foreground" : "text-muted-foreground")}>{t}</button>)}
            <span className="ml-auto flex items-center gap-3 text-xs">{episodes.map((e) => <a key={e} href={`#/episodes/${encodeURIComponent(e)}/shorts`} className="underline">Shorts of {e}</a>)}</span>
          </nav>
          {tab === "Upload" && <UploadTab view={view} onChanged={load} />}
          {tab === "Playlists" && <PlaylistsTab />}
          {tab === "Tidy" && <TidyTab />}
          {tab === "Stats" && <StatsTab packs={view.packs} />}
          <section aria-label="By hand" className="mt-10 rounded-xl border border-border p-4">
            <h2 className="mb-2 text-sm font-medium">By hand, in YouTube</h2>
            <p className="mb-2 text-xs text-muted-foreground">YouTube gives apps no way to do these.</p>
            <ul className="grid gap-1 text-xs sm:grid-cols-2">{view.byHand.map((b) => <li key={b.what}>{b.what}: <span className="text-muted-foreground">{b.where}</span></li>)}</ul>
          </section>
        </>
      )}
    </main>
  );
}
