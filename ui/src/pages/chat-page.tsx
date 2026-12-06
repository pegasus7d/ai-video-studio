import { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, Film, Pencil, Sparkles } from "lucide-react";
import { ChatTurn } from "@/components/chat-turn";
import { Composer } from "@/components/composer";
import { Sidebar } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import { useThread } from "@/lib/use-thread";
import type { Reply } from "@/lib/chat-types";
import type { RunView } from "@/lib/types";

/**
 * The whole product, from one box.
 *
 * Shaped like the chat apps people already use: an empty state centred on the
 * screen with the composer in the middle, which drops to the bottom once the
 * conversation starts. Nothing else is on the page, because everything this
 * product does is reachable by typing.
 */
const STARTERS = [
  { icon: Film, label: "Make a video", text: "make a video about the Antikythera mechanism" },
  { icon: Pencil, label: "Edit a shot", text: "make shot 2 seven seconds" },
  { icon: Clapperboard, label: "Render it", text: "render it" },
  { icon: Sparkles, label: "See the frames", text: "show me the frames" },
];

export function ChatPage() {
  const [thread, setThread, clearThread] = useThread();
  const { turns, runId, head } = thread;
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);

  useEffect(() => {
    void fetch("/api/runs")
      .then((r) => r.json() as Promise<{ runs: RunView[] }>)
      .then((b) => {
        // History hands a run over through one key rather than a route param, so
        // the chat stays the only page that owns thread state.
        const pending = localStorage.getItem("avs.resume");
        if (pending === null) return;
        localStorage.removeItem("avs.resume");
        const run = b.runs.find((r) => r.runId === pending);
        if (run !== undefined) {
          setThread({
            turns: [{ role: "studio", reply: { kind: "run", runId: run.runId } }],
            runId: run.runId,
          });
        }
      })
      .catch(() => undefined);
    // setThread is stable enough for a mount-only effect; resuming twice would
    // overwrite a conversation the person had already started.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Pick up an earlier run: its card goes in the stream and the thread stands on it. */
  const resume = (run: RunView): void => {
    setThread({
      turns: [{ role: "studio", reply: { kind: "run", runId: run.runId } }],
      runId: run.runId,
    });
  };

  const send = useCallback(async (text: string) => {
    setThread({ ...thread, turns: [...thread.turns, { role: "you", text }] });
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text,
          ...(runId === undefined ? {} : { runId }),
          ...(head === undefined ? {} : { head }),
        }),
      });
      const reply = await res.json() as Reply;
      // Where the thread now stands. Only references are kept; the run card
      // re-subscribes on reload and shows the current truth, not a snapshot.
      setThread({
        turns: [...thread.turns, { role: "you", text }, { role: "studio", reply }],
        ...(reply.kind === "run" ? { runId: reply.runId } : runId === undefined ? {} : { runId }),
        ...(reply.kind === "staged" ? { head: reply.head }
          : reply.kind === "head" ? (reply.head === null ? {} : { head: reply.head })
          : reply.kind === "run" ? {}
          : head === undefined ? {} : { head }),
      });
    } catch {
      setThread({
        ...thread,
        turns: [...thread.turns, { role: "you", text },
          { role: "studio", reply: { kind: "refused", reason: "The studio did not answer. Is `bun run ui` still running?" } }],
      });
    } finally {
      setBusy(false);
    }
  }, [thread, runId, head, setThread]);

  const empty = turns.length === 0;

  return (
    <div className="flex h-screen">
      <Sidebar
        {...(runId === undefined ? {} : { currentRunId: runId })}
        onNew={clearThread}
        onPick={resume}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex items-center justify-end px-6 py-4">
        <nav className="flex items-center gap-4">
          {runId !== undefined && (
            <span className="mono text-[11px] text-muted-foreground">
              {runId}{head === undefined ? "" : " · edited"}
            </span>
          )}
          {turns.length > 0 && (
            <button
              onClick={clearThread}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              New
            </button>
          )}
          <a href="#/history" className="text-xs text-muted-foreground hover:text-foreground">
            History
          </a>
        </nav>
      </header>

      {empty ? (
        // Centred on the screen until there is something to read.
        <main className="flex flex-1 flex-col items-center justify-center px-6 pb-24">
          <h1 className="mb-2 text-center text-[2rem] font-semibold tracking-tight">
            What should we make?
          </h1>
          <p className="mb-9 text-center text-sm text-muted-foreground">
            Narrated video, generated on this machine. No API keys, nothing leaves the laptop.
          </p>

          <div className="w-full max-w-2xl">
            <Composer onSubmit={(t) => void send(t)} busy={busy} autoFocus />
          </div>

          <div className="mt-6 flex max-w-2xl flex-wrap justify-center gap-2">
            {STARTERS.map(({ icon: Icon, label, text }) => (
              <button
                key={label}
                onClick={() => void send(text)}
                className={cn(
                  "flex items-center gap-2 rounded-xl border border-border bg-card/60 px-3.5 py-2",
                  "text-xs text-muted-foreground transition",
                  "hover:border-primary/40 hover:bg-card hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

        </main>
      ) : (
        <>
          <main className="flex-1 px-6">
            <div className="mx-auto flex max-w-3xl flex-col gap-5 py-4">
              {turns.map((t, i) => <ChatTurn key={i} turn={t} />)}
              <div ref={bottom} className="h-2" />
            </div>
          </main>

          {/* Drops to the bottom once the conversation has started. */}
          <div className="sticky bottom-0 bg-gradient-to-t from-background via-background to-transparent px-6 pb-5 pt-8">
            <div className="mx-auto max-w-3xl">
              <Composer onSubmit={(t) => void send(t)} busy={busy} />
              <p className="mt-2 text-center text-[11px] text-muted-foreground/70">
                Renders take minutes and run on this machine. One at a time.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
    </div>
  );
}
