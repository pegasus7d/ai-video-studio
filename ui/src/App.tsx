import { useCallback, useEffect, useState } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { StageRow } from "@/components/stage-row";
import { useRun } from "@/lib/use-run";
import type { RunView } from "@/lib/types";

const PROFILES = [
  ["hybrid-fast", "hybrid-fast · 1280×720 gen, ~65s/image"],
  ["hybrid", "hybrid · full 1920×1080, ~180s/image"],
  ["mock", "mock · seconds, no models"],
  ["fast", "fast"],
  ["voiced", "voiced"],
] as const;

const FORMATS = [
  ["long", "long · 1920×1080"],
  ["short", "short · 1080×1920"],
  ["demo", "demo · 960×540"],
] as const;

export default function App() {
  const [runs, setRuns] = useState<RunView[]>([]);
  const [selected, setSelected] = useState<string>();
  const [profile, setProfile] = useState("hybrid-fast");
  const [format, setFormat] = useState("long");
  const [starting, setStarting] = useState(false);
  const run = useRun(selected);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/runs").catch(() => undefined);
    if (res === undefined) return;
    const body = await res.json() as { runs: RunView[] };
    setRuns(body.runs);
    setSelected((cur) => cur ?? body.runs[0]?.runId);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const start = async () => {
    setStarting(true);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile, format, project: "ui", minutes: 4 }),
      });
      const { runId } = await res.json() as { runId: string };
      await refresh();
      setSelected(runId);
    } finally {
      setStarting(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-5 pb-24 pt-8">
      <header className="mb-5">
        <h1 className="text-sm font-semibold tracking-wide">avs</h1>
        <p className="text-xs text-muted-foreground">
          {run === undefined
            ? "no run selected"
            : `${run.runId} · ${run.status}`}
        </p>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Select value={profile} onValueChange={setProfile}>
          <SelectTrigger className="w-[270px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {PROFILES.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={format} onValueChange={setFormat}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {FORMATS.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
          </SelectContent>
        </Select>

        <Button onClick={() => void start()} disabled={starting}>
          <Play className="h-3 w-3" /> {starting ? "starting" : "Start run"}
        </Button>

        {runs.length > 0 && (
          <Select value={selected ?? ""} onValueChange={setSelected}>
            <SelectTrigger className="w-[210px]"><SelectValue placeholder="pick a run" /></SelectTrigger>
            <SelectContent>
              {runs.map((r) => (
                <SelectItem key={r.runId} value={r.runId}>{r.runId} · {r.status}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {run === undefined ? (
        <Card className="px-4 py-10 text-center text-muted-foreground">
          Nothing to show. Start a run, or pick one that is already going.
        </Card>
      ) : (
        <>
          {run.status !== "running" && (
            <Card className={`mb-4 px-3 py-2 text-xs ${
              run.status === "done" ? "text-success" : "text-destructive"}`}>
              {run.status === "done" ? "Run finished." : "Run failed — open the stage marked ✕."}
            </Card>
          )}

          <div className="flex flex-col gap-1.5">
            {run.stages.map((stage) => (
              <StageRow
                key={stage.stage}
                stage={stage}
                // image is the slow stage and the one worth watching; the rest start shut.
                defaultOpen={stage.stage === "image"}
              />
            ))}
          </div>

          {run.outputs.map((path) => (
            <video
              key={path}
              controls
              className="mt-5 w-full rounded-lg border border-border bg-black"
              src={`/api/file?path=${encodeURIComponent(path)}`}
            />
          ))}
        </>
      )}
    </main>
  );
}
