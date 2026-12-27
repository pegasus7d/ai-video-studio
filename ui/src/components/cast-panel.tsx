import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Play, Users, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { CastRow, CastView, Language } from "@/lib/cast-types";
import { cn } from "@/lib/utils";

/**
 * The cast (ADR 0051): who speaks as whom, set once and used by every film. Closed until asked for, like the
 * workflow; one row a person, in plain words. What the chat changes shows here, because `version` grows with it.
 */
const FIELD = "h-8 rounded-md border border-border bg-card px-2 text-xs";
const NONE: Record<Language, string> = { hi: "Ritvik, unless you choose", en: "the usual voice" };

export function CastPanel({ version }: { version: number }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<CastView>();
  const [id, setId] = useState<string>();
  const [language, setLanguage] = useState<Language>("hi");
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    let live = true;
    void fetch("/api/cast").then((r) => r.json() as Promise<CastView>).then((v) => { if (live) setView(v); })
      .catch(() => { if (live) setError("The studio did not answer."); });
    return () => { live = false; };
  }, [open, version]);

  const series = view?.series.find((s) => s.id === id) ?? view?.series[0];
  const save = useCallback(async (change: { who: string; voice?: string; style?: string }) => {
    if (series === undefined) return;
    const res = await fetch(`/api/cast/${series.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
    const out = await res.json() as CastView & { error?: string };
    setError(res.ok ? undefined : out.error ?? "That was not saved.");
    if (res.ok) setView(out);
  }, [series]);

  return (
    <>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
              className="flex items-center gap-1.5 rounded-md border border-border bg-card/80 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground">
        <Users className="h-3.5 w-3.5" /> Cast
      </button>
      {/* On the page itself: inside the button's own layer, the Workflow button covered the way to close it. */}
      {open && createPortal(
        <aside aria-label="cast" className="fixed inset-y-0 right-0 z-30 flex w-full flex-col border-l border-border bg-background sm:w-[30rem]">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-medium">Who speaks as whom</h2>
              <p className="text-xs text-muted-foreground">Set it once. Every new film uses it.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close the cast" className="rounded-md p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            {(view?.series.length ?? 0) > 1 && (
              <select aria-label="series" className={FIELD} value={series?.id} onChange={(e) => setId(e.target.value)}>
                {view!.series.map((s) => <option key={s.id}>{s.id}</option>)}
              </select>
            )}
            {(["hi", "en"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={l === language} onClick={() => setLanguage(l)}
                      className={cn("rounded-md border border-border px-2.5 py-1 text-xs", l === language ? "bg-muted text-foreground" : "text-muted-foreground")}>
                {l === "hi" ? "Hindi" : "English"}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-6">
            {error !== undefined && <p role="alert" className="text-xs text-destructive">{error}</p>}
            {series?.problems[language] !== undefined && <p role="alert" className="text-xs text-destructive">{series.problems[language]}</p>}
            {series?.rows.map((r) => (
              <Row key={`${series.id} ${r.who} ${language} ${r.voices[language] ?? ""} ${r.style}`} row={r} language={language} view={view!} onSave={save} />
            ))}
            <p className="text-xs text-muted-foreground">Style can be deep, high, eerie, slow or fast, or “very” one of them. Other words are kept as a note.</p>
          </div>
        </aside>, document.body)}
    </>
  );
}

function Row({ row, language, view, onSave }: { row: CastRow; language: Language; view: CastView; onSave: (c: { who: string; voice?: string; style?: string }) => Promise<void> }) {
  const had = row.voices[language] ?? "";
  const [voice, setVoice] = useState(had);
  const [style, setStyle] = useState(row.style);
  const changed = { ...(voice === had ? {} : { voice }), ...(style.trim() === row.style ? {} : { style: style.trim() }) };
  return (
    <Card className="space-y-2 px-3.5 py-3">
      <div className="flex items-center gap-2">
        <span className="w-20 shrink-0 truncate text-sm">{row.who}</span>
        <select aria-label={`${row.who}'s voice`} className={cn(FIELD, "min-w-0 flex-1")} value={voice} onChange={(e) => setVoice(e.target.value)}>
          {had === "" && <option value="">{row.who === "Narrator" ? NONE[language] : "no voice yet"}</option>}
          {view.voices.filter((v) => v.language === language).map((v) => <option key={v.id} value={v.id}>{v.name} — {v.says}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <input aria-label={`${row.who}'s style`} placeholder="style, e.g. deep, eerie" maxLength={200} className={cn(FIELD, "min-w-0 flex-1")} value={style} onChange={(e) => setStyle(e.target.value)} />
        <button type="button" aria-label={`Save ${row.who}`} disabled={Object.keys(changed).length === 0} onClick={() => void onSave({ who: row.who, ...changed })}
                className="h-8 rounded-md bg-primary px-3 text-xs text-primary-foreground disabled:opacity-40">Save</button>
      </div>
      {voice !== "" && <Sample voice={voice} style={style.trim()} label={`Play a sample of ${row.who}`} />}
    </Card>
  );
}

/** ▶ a short line in that voice. The first time it is made on the Mac, which takes a moment; then it is kept. */
function Sample({ voice, style, label }: { voice: string; style: string; label?: string }) {
  const [state, setState] = useState<{ url?: string; making?: boolean; error?: string }>({});
  useEffect(() => setState({}), [voice, style]);
  const play = async () => {
    setState({ making: true });
    try {
      const res = await fetch(`/api/cast/sample?${new URLSearchParams({ voice, style }).toString()}`);
      setState(res.ok ? { url: URL.createObjectURL(await res.blob()) } : { error: (await res.json() as { error?: string }).error ?? "There is no sample." });
    } catch { setState({ error: "The studio did not answer." }); }
  };
  if (state.url !== undefined) return <audio controls autoPlay src={state.url} className="h-8 w-full" />;
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <button type="button" aria-label={label} disabled={state.making} onClick={() => void play()} className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 hover:text-foreground">
        {state.making === true ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} <span>{state.making === true ? "Making it…" : "Play sample"}</span>
      </button>
      {state.error !== undefined && <span role="alert">{state.error}</span>}
    </div>
  );
}

/** A change to the cast made in the chat: one line, and the voice to hear. */
export function CastTurn({ says, voice, style }: { says: string; voice: string; style: string }) {
  return (
    <Card className="space-y-2 px-3.5 py-3">
      <p className="flex items-center gap-2 text-sm"><Users className="h-3.5 w-3.5 text-muted-foreground" /> <span>{says}</span></p>
      <Sample voice={voice} style={style} />
    </Card>
  );
}
