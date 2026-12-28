import { useState } from "react";
import { Button } from "@/components/ui/button";
import { askStudio, why } from "@/lib/ask-studio";
import type { PackView, StatsView } from "@/lib/channel-types";

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
const idOf = (text: string): string => /(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/u.exec(text)?.[1] ?? text.trim();

/** What YouTube counted for one video. Numbers, and no opinion on them. */
export function StatsTab({ packs }: { packs: PackView[] }) {
  const up = packs.filter((p) => p.url !== undefined);
  const [text, setText] = useState(up[0]?.url ?? "");
  const [stats, setStats] = useState<StatsView>();
  const [error, setError] = useState<string>();
  const show = (): void => { askStudio<StatsView>(`youtube/stats/${encodeURIComponent(idOf(text))}`).then((s) => { setStats(s); setError(undefined); }, (e: unknown) => { setStats(undefined); setError(why(e)); }); };
  const rows: Array<[string, string]> = stats === undefined ? [] : [
    ["Views", stats.views.toLocaleString()], ["Likes", stats.likes.toLocaleString()], ["Comments", stats.comments.toLocaleString()],
    ["Watch time", stats.watched === undefined ? "no report yet" : `${stats.watched.hours.toFixed(1)} hours`],
    ["Average view", stats.watched === undefined ? "no report yet" : `${clock(stats.watched.averageS)} (${stats.watched.averagePercent.toFixed(0)}%)`],
    ["Click-through rate", "only in Studio"],
  ];
  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); show(); }}>
        <input aria-label="Video" placeholder="A video’s link or id" className="h-8 w-72 rounded-md border border-border bg-card px-2 text-xs" value={text} onChange={(e) => setText(e.target.value)} />
        <Button size="sm" variant="outline" type="submit" disabled={idOf(text) === ""}>Show</Button>
      </form>
      {error !== undefined && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {stats !== undefined && (
        <section aria-label="Stats" className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 text-sm font-medium">{stats.title}</h3>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">{rows.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}</dl>
          <p className="mt-3 text-xs text-muted-foreground">Watch time and average view come from YouTube’s report, two to three days behind.</p>
        </section>
      )}
    </div>
  );
}
