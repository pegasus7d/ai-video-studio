import { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, Film, Loader2, Pencil, Sparkles } from "lucide-react";
import { ChatTurn } from "@/components/chat-turn";
import { Composer } from "@/components/composer";
import { Sidebar } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import { useThread } from "@/lib/use-thread";
import { useUploads } from "@/lib/use-uploads";
import { waitingFor } from "@/lib/waiting";
import type { Reply, Turn } from "@/lib/chat-types";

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
  const thread = useThread();
  const { threadId, turns, runId, head, threads } = thread;
  const [busy, setBusy] = useState(false);
  const uploads = useUploads(threadId, () => thread.start());

  /**
   * A refused file is said OUT LOUD in the conversation, not swallowed. The reason
   * matters — "cannot use a pdf" is actionable, a file that silently never appears
   * is not.
   */
  const attach = useCallback(async (files: File[]) => {
    const refused = await uploads.attach(files);
    for (const reason of refused) {
      thread.record({ role: "studio", reply: { kind: "refused", reason } });
    }
  }, [uploads, thread]);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);

  const send = useCallback(async (text: string) => {
    // A thread exists before the first word, so every message has somewhere to live.
    const id = threadId ?? await thread.start();
    // Consumed by this message: the chips move out of the composer and into the
    // turn, because the composer is where PENDING things live and these are spent.
    const carried = uploads.attachments;
    thread.record(carried.length === 0
      ? { role: "you", text }
      : { role: "you", text, attachments: carried });
    uploads.consume();
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text, threadId: id,
          ...(carried.length === 0 ? {} : { attachments: carried }),
          ...(runId === undefined ? {} : { runId }),
          ...(head === undefined ? {} : { head }),
        }),
      });
      const reply = await res.json() as Reply;
      thread.record({ role: "studio", reply });
      if (reply.kind === "refused") uploads.reload();
      if (reply.kind === "run") thread.setPosition({ runId: reply.runId, head: undefined });
      if (reply.kind === "staged") thread.setPosition({ head: reply.head });
      if (reply.kind === "head") thread.setPosition({ head: reply.head ?? undefined });
      thread.refreshThreads();
    } catch {
      thread.record({
        role: "studio",
        reply: { kind: "refused", reason: "The studio did not answer. Is `bun run ui` still running?" },
      });
    } finally {
      setBusy(false);
    }
  }, [thread, threadId, runId, head, uploads]);

  const empty = turns.length === 0;
  const waiting = waitingFor(turns, Date.now());
  const { reload } = thread;
  // The page that sent it gets the answer itself (busy); a reloaded one asks until it is there.
  useEffect(() => {
    if (busy || waiting?.on !== true) return;
    const t = setTimeout(reload, 3000);
    return () => clearTimeout(t);
  }, [busy, turns, waiting?.on, reload]);

  return (
    <div className="flex h-screen">
      <Sidebar
        threads={threads}
        {...(threadId === undefined ? {} : { currentId: threadId })}
        onNew={() => void thread.start()}
        onPick={thread.open}
        onRename={thread.rename}
        onDelete={thread.remove}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex items-center justify-end px-6 py-4">
        <nav className="flex items-center gap-4">
          {runId !== undefined && (
            <span className="mono text-[11px] text-muted-foreground">
              {runId}{head === undefined ? "" : " · edited"}
            </span>
          )}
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
            <Composer
              onSubmit={(t) => void send(t)}
              busy={busy}
              autoFocus
              attachments={uploads.attachments}
              threadId={threadId}
              onAttach={(f) => void attach(f)}
              onDetach={uploads.detach}
            />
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
              {turns.map((t: Turn, i: number) => <ChatTurn key={i} turn={t} threadId={threadId} />)}
              {waiting !== undefined && (
                <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                  {waiting.on && <Loader2 className="h-4 w-4 animate-spin" />} {waiting.says}
                </p>
              )}
              <div ref={bottom} className="h-2" />
            </div>
          </main>

          {/* Drops to the bottom once the conversation has started. */}
          <div className="sticky bottom-0 bg-gradient-to-t from-background via-background to-transparent px-6 pb-5 pt-8">
            <div className="mx-auto max-w-3xl">
              <Composer
                onSubmit={(t) => void send(t)}
                busy={busy}
                attachments={uploads.attachments}
                threadId={threadId}
                onAttach={(f) => void attach(f)}
                onDetach={uploads.detach}
              />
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
