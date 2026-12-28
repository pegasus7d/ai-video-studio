import { useCallback, useEffect, useState } from "react";
import { AskFirst } from "@/components/ask-first";
import { Button } from "@/components/ui/button";
import { askStudio, why } from "@/lib/ask-studio";
import type { TidyView, VideoRow } from "@/lib/channel-types";

/** Which Shorts stay Public and which become Unlisted: seen first, applied after. */
export function TidyTab() {
  const [top, setTop] = useState("25");
  const [plan, setPlan] = useState<TidyView & { top: string }>();
  const [last, setLast] = useState<{ at: string; count: number }>();
  const [says, setSays] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const saved = useCallback(() => { askStudio<{ last?: { at: string; count: number } }>("youtube/tidy").then((r) => setLast(r.last), () => {}); }, []);
  useEffect(saved, [saved]);
  const keepTop = Number(top), good = Number.isInteger(keepTop) && keepTop >= 1;
  const send = async (body: Record<string, unknown>): Promise<void> => {
    setBusy(true); setError(undefined); setSays([]);
    try {
      const out = await askStudio<TidyView & { says?: string[] }>("youtube/tidy", { keepTop, ...body });
      if (out.says === undefined) setPlan({ ...out, top }); else { setPlan(undefined); setSays(out.says); saved(); }
    } catch (err) { setError(why(err)); } finally { setBusy(false); }
  };
  const shown = plan?.top === top ? plan : undefined;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">The Shorts with the most views stay Public. The others become Unlisted: they leave the channel’s page and keep their views and links. A list is saved first, so it can be undone.</p>
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor="keep-top">Keep the top</label>
        <input id="keep-top" inputMode="numeric" className="h-8 w-16 rounded-md border border-border bg-card px-2 text-xs" value={top} onChange={(e) => setTop(e.target.value)} />
        <Button size="sm" variant="outline" disabled={!good || busy} onClick={() => void send({})}>Show me</Button>
      </div>
      {error !== undefined && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {says.map((s) => <p key={s} role="status" className="text-sm">{s}</p>)}
      {shown !== undefined && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Rows title={`Stay Public (${shown.keep.length})`} rows={shown.keep} />
            <Rows title={`Become Unlisted (${shown.go.length})`} rows={shown.go} />
          </div>
          {shown.unsure.length > 0 && <Rows title={`Left alone: YouTube does not say if these are Shorts (${shown.unsure.length})`} rows={shown.unsure} />}
          {shown.go.length > 0 ? <Button size="sm" disabled={busy} onClick={() => void send({ go: shown.go.map((v) => v.id), confirmed: true })}>Make these {shown.go.length} Unlisted</Button> : <p className="text-sm">Nothing to change.</p>}
        </>
      )}
      {last !== undefined && (
        <div className="border-t border-border pt-4">
          <AskFirst key={last.at} label="Undo the last tidy" path="youtube/tidy/undo" yes="Make them Public again" canSend body={{}} onDone={saved}>
            <span className="text-xs text-muted-foreground">{last.count} Shorts, {new Date(last.at).toLocaleString()}</span>
          </AskFirst>
        </div>
      )}
    </div>
  );
}

const Rows = ({ title, rows }: { title: string; rows: VideoRow[] }) => (
  <section aria-label={title} className="rounded-xl border border-border bg-card p-4">
    <h3 className="mb-2 text-sm font-medium">{title}</h3>
    <ul className="max-h-80 space-y-1 overflow-y-auto text-xs">{rows.map((v) => <li key={v.id} className="flex justify-between gap-3"><span className="truncate">{v.title}</span> <span className="shrink-0 text-muted-foreground">{v.views.toLocaleString()} views</span></li>)}</ul>
  </section>
);
