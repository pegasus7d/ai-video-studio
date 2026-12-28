import { useCallback, useEffect, useState } from "react";
import { Pencil, Play, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FrameGrid } from "@/components/frame-grid";
import { Hero } from "@/components/hero";
import { OutputView } from "@/components/output-view";
import { StageRow } from "@/components/stage-row";
import { useFrames } from "@/lib/use-frames";
import { useRun } from "@/lib/use-run";
import { EditorPage } from "@/pages/editor-page";
import { ChannelPage } from "@/pages/channel-page";
import { ChatPage } from "@/pages/chat-page";
import { ShortsPage } from "@/pages/shorts-page";
import { threadFromHash } from "@/lib/use-thread";
import type { RunView } from "@/lib/types";

const PROFILES = [
  ["hybrid-fast", "hybrid-fast", "1280x720 generation"],
  ["hybrid", "hybrid", "full 1920×1080 · ~180s a frame"],
  ["mock", "mock", "seconds · no models"],
  ["fast", "fast", "fixture script · real voice"],
  ["voiced", "voiced", "Kokoro narration"],
] as const;

const FORMATS = [
  ["long", "16:9", "1920 × 1080"],
  ["short", "9:16", "1080 × 1920"],
  ["demo", "16:9 small", "960 × 540"],
] as const;

const VIDEO = /\.(mp4|mov|webm|m4v)$/iu;

/** `#/runs/<id>/edit` — hash routing, because the server already serves index.html
 *  for every non-API path and a router would be a dependency for one route. */
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = (): void => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHashRoute();
  const editing = /^#\/runs\/([^/]+)\/edit$/u.exec(hash)?.[1];
  const [runs, setRuns] = useState<RunView[]>([]);
  const [selected, setSelected] = useState<string>();
  const [profile, setProfile] = useState("hybrid-fast");
  const [format, setFormat] = useState("long");
  const [starting, setStarting] = useState(false);

  const run = useRun(selected);
  const frames = useFrames(selected, run?.status === "running");
  const imageStage = run?.stages.find((s) => s.stage === "image");
  const expected = (imageStage?.units ?? 0) + (imageStage?.reused ?? 0);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/runs").catch(() => undefined);
    if (res === undefined) return;
    const body = await res.json() as { runs: RunView[] };
    setRuns(body.runs);
    setSelected((cur) => cur ?? body.runs[0]?.runId);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  // Pick up runs started elsewhere — the CLI writes the same logs the server reads.
  useEffect(() => {
    const id = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(id);
  }, [refresh]);

  const start = async (): Promise<void> => {
    setStarting(true);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          profile, format, project: "ui", fixtures: "fixtures/spiderman", minutes: 4,
        }),
      });
      const { runId } = await res.json() as { runId: string };
      await refresh();
      setSelected(runId);
    } finally {
      setStarting(false);
    }
  };

  const elapsed = run === undefined ? ""
    : `${(((run.endedAt ?? Date.now()) - run.startedAt) / 1000).toFixed(0)}s`;

  // Chat is the product. The status page stays reachable at #/runs for a CLI-started
  // render, which the chat does not know about.
  if (hash === "" || hash === "#/" || hash === "#/chat" || threadFromHash(hash) !== undefined) return <ChatPage />;

  if (hash === "#/channel") return <ChannelPage />;
  const shortsOf = /^#\/episodes\/([^/]+)\/shorts$/u.exec(hash)?.[1];
  if (shortsOf !== undefined) return <ShortsPage id={decodeURIComponent(shortsOf)} />;

  if (editing !== undefined) {
    return (
      <EditorPage
        runId={editing}
        onBack={() => { window.location.hash = ""; }}
        onRendering={(next) => { window.location.hash = ""; setSelected(next); void refresh(); }}
      />
    );
  }

  return (
    <div className="min-h-screen">
      <main className="mx-auto max-w-5xl px-6 pb-28 pt-10">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              ai video studio
            </h1>
            <p className="mono mt-1 text-xs text-muted-foreground">
              {run === undefined
                ? "local pipeline · nothing selected"
                : `${run.runId} · ${run.status} · ${elapsed}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={profile} onValueChange={setProfile}>
              <SelectTrigger className="h-9 w-[190px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PROFILES.map(([id, name, hint]) => (
                  <SelectItem key={id} value={id}>
                    <span className="font-medium">{name}</span>
                    <span className="ml-2 text-muted-foreground">{hint}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={format} onValueChange={setFormat}>
              <SelectTrigger className="h-9 w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FORMATS.map(([id, name, hint]) => (
                  <SelectItem key={id} value={id}>
                    <span className="font-medium">{name}</span>
                    <span className="ml-2 text-muted-foreground">{hint}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button className="h-9 px-4" onClick={() => void start()} disabled={starting}>
              {starting ? <Sparkles className="h-3.5 w-3.5 animate-pulse" /> : <Play className="h-3.5 w-3.5" />}
              {starting ? "starting" : "Generate"}
            </Button>
          </div>
        </header>

        {run === undefined ? (
          <div className="flex aspect-video w-full items-center justify-center rounded-2xl border border-border bg-card">
            <p className="text-sm text-muted-foreground">Press Generate to start a render.</p>
          </div>
        ) : (
          <>
            <Hero run={run} {...(frames.at(-1) !== undefined ? { poster: frames.at(-1)!.path } : {})} />

            {run.status === "done" && (
              <Button
                variant="outline"
                className="mt-4"
                onClick={() => { window.location.hash = `#/runs/${run.runId}/edit`; }}
              >
                <Pencil className="h-3 w-3" /> Edit this run
              </Button>
            )}

            <FrameGrid frames={frames} expected={expected} />

            <section className="mt-8">
              <h2 className="mb-3 text-sm font-semibold tracking-tight">Pipeline</h2>
              <div className="flex flex-col gap-1.5">
                {run.stages.map((stage) => <StageRow key={stage.stage} stage={stage} />)}
              </div>
            </section>

            {run.outputs.filter((p) => !VIDEO.test(p)).map((path) => (
              <OutputView key={path} path={path} />
            ))}

            {runs.length > 1 && (
              <section className="mt-8">
                <h2 className="mb-3 text-sm font-semibold tracking-tight">History</h2>
                <Select value={selected ?? ""} onValueChange={setSelected}>
                  <SelectTrigger className="h-9 w-full max-w-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {runs.map((r) => (
                      <SelectItem key={r.runId} value={r.runId}>
                        <span className="mono">{r.runId}</span>
                        <span className="ml-2 text-muted-foreground">{r.status}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
