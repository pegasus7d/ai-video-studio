import { useCallback, useEffect, useState } from "react";
import type { EpisodeView } from "@/lib/episode-types";

/** How often a scene that is being made is asked after. */
const EVERY_MS = 4000;
interface Answer { error?: string; ask?: { says: string } }

/** An episode and what a hand can do to it (ADR 0056). `version` grows with the chat, whose changes show here too. */
export function useEpisode(version: number) {
  const [all, setAll] = useState<Array<{ id: string; title: string }>>();
  const [id, setId] = useState<string>();
  const [view, setView] = useState<EpisodeView>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void fetch("/api/episodes").then((r) => r.json() as Promise<{ episodes: Array<{ id: string; title: string }> }>)
      .then((r) => { if (live) { setAll(r.episodes); setId((now) => now ?? r.episodes[0]?.id); } }).catch(() => { if (live) setError("The studio did not answer."); });
    return () => { live = false; };
  }, [version]);
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    void fetch(`/api/episodes/${id}`).then(async (r) => { const v = await r.json() as EpisodeView & Answer; if (live) { if (r.ok) setView(v); else setError(v.error); } }).catch(() => { if (live) setError("The studio did not answer."); });
    return () => { live = false; };
  }, [id, version, tick]);

  const busy = view !== undefined && (view.joining || view.scenes.some((s) => s.making));
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setTick((n) => n + 1), EVERY_MS);
    return () => clearInterval(timer);
  }, [busy]);

  const post = useCallback(async (path: string, body: unknown): Promise<Answer | undefined> => {
    try {
      const res = await fetch(`/api/episodes/${id}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json() as Answer;
      setError(res.ok ? undefined : out.error ?? "That was not done.");
      return res.ok ? out : undefined;
    } catch { setError("The studio did not answer."); return undefined; }
    finally { setTick((n) => n + 1); }
  }, [id]);

  return {
    all, view, error, busy, pick: setId,
    change: (op: Record<string, unknown>) => post("ops", { ops: [op] }),
    /** The cost to agree to, when it has to be asked. */
    make: async (n: number, confirmed: boolean) => (await post(`scenes/${n}/make`, { confirmed }))?.ask?.says,
    join: (anyway: boolean) => post("join", { anyway }),
  };
}
