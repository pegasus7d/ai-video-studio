import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EditHistory } from "@/components/edit-history";
import { PromptBox } from "@/components/prompt-box";
import { describeOp, shotNumber } from "@/lib/edit-describe";
import type { EditGraphView, ShotFacts, StageResult } from "@/lib/edit-types";

/**
 * Edit a rendered video by describing the change.
 *
 * Staging is free and rendering is the expensive step, so they are separate: every
 * instruction becomes a visible card first, and one explicit button spends the
 * minutes. That is not friction — it is where the cost already is.
 */
export function EditorPage({ runId, onBack, onRendering }: {
  runId: string;
  onBack: () => void;
  onRendering: (newRunId: string) => void;
}) {
  const [shots, setShots] = useState<ShotFacts[]>([]);
  const [graph, setGraph] = useState<EditGraphView>({ nodes: [], branchPoints: [] });
  const [head, setHead] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();

  const load = useCallback(async () => {
    const [t, g] = await Promise.all([
      fetch(`/api/runs/${runId}/timeline`).then((r) => r.json() as Promise<{ shots: ShotFacts[] }>),
      fetch(`/api/runs/${runId}/edits/graph`).then((r) => r.json() as Promise<EditGraphView>),
    ]).catch(() => [undefined, undefined] as const);
    if (t !== undefined) setShots(t.shots);
    if (g !== undefined) setGraph(g);
  }, [runId]);

  useEffect(() => { void load(); }, [load]);

  const stage = async (instruction: string): Promise<void> => {
    setBusy(true);
    setNote(undefined);
    try {
      const res = await fetch(`/api/runs/${runId}/edits`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instruction, ...(head === undefined ? {} : { parent: head }) }),
      });
      const body = await res.json() as StageResult;
      if ("needsModel" in body) {
        // Honest rather than a guess: the deterministic parser handles instructions
        // naming a shot and a number or a quoted string, and says so when it cannot.
        setNote(`"${instruction}" needs the model, which is not wired up yet. ` +
          `Try naming a shot — "make shot 2 seven seconds".`);
        return;
      }
      setHead(body.head);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const render = async (): Promise<void> => {
    if (head === undefined) return;
    setBusy(true);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fromRun: runId, atNode: head }),
      });
      const { runId: next } = await res.json() as { runId: string };
      onRendering(next);
    } finally {
      setBusy(false);
    }
  };

  const applied = graph.nodes.filter((n) => {
    const ids = new Set<string>();
    let c = head;
    const byId = new Map(graph.nodes.map((x) => [x.id, x]));
    while (c !== undefined) { ids.add(c); c = byId.get(c)?.parent ?? undefined; }
    return ids.has(n.id);
  });

  return (
    <main className="mx-auto max-w-5xl px-6 pb-28 pt-8">
      <header className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="h-3 w-3" /> back</Button>
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Edit</h1>
          <p className="mono text-xs text-muted-foreground">{runId} · {shots.length} shots</p>
        </div>
      </header>

      <PromptBox onSubmit={(i) => void stage(i)} busy={busy} />
      {note !== undefined && (
        <Card className="mt-3 border-warning/40 px-3 py-2 text-xs text-muted-foreground">{note}</Card>
      )}

      <section className="mt-7 grid gap-6 md:grid-cols-[1fr_320px]">
        <div>
          <h2 className="mb-2 text-sm font-semibold tracking-tight">Shots</h2>
          <div className="flex flex-col gap-1">
            {shots.map((s) => (
              <Card key={s.id} className="flex items-baseline gap-3 px-3 py-1.5 text-xs">
                <span className="mono w-10 shrink-0 text-muted-foreground">
                  {shotNumber(s.id) ?? s.id}
                </span>
                <span className="mono w-14 shrink-0 text-muted-foreground">
                  {(s.durationMs / 1000).toFixed(1)}s
                </span>
                <span className="truncate text-muted-foreground">{s.cues.join(" ") || "—"}</span>
              </Card>
            ))}
          </div>
        </div>

        <aside>
          <h2 className="mb-2 text-sm font-semibold tracking-tight">History</h2>
          <EditHistory graph={graph} head={head} onSelect={setHead} />
        </aside>
      </section>

      <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-3">
          <span className="flex-1 truncate text-xs text-muted-foreground">
            {applied.length === 0
              ? "No edits staged."
              : `${applied.length} edit${applied.length === 1 ? "" : "s"} · ` +
                `${describeOp(applied[applied.length - 1]!.op)}`}
          </span>
          {/* Said plainly: render is still one unit, so any edit re-encodes the lot. */}
          <span className="hidden text-xs text-muted-foreground sm:block">
            re-encodes the whole video
          </span>
          <Button onClick={() => void render()} disabled={busy || head === undefined}>
            <Clapperboard className="h-3 w-3" /> Render
          </Button>
        </div>
      </div>
    </main>
  );
}
