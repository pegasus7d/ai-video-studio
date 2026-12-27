import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { ChatTurn } from "@/components/chat-turn";
import { Composer } from "@/components/composer";
import { Sidebar } from "@/components/sidebar";
import { HOME_LINE, starters } from "@/components/starters";
import { CastPanel } from "@/components/cast-panel";
import { GraphSide } from "@/components/graph-side";
import { workflowSaid } from "@/lib/workflow-open";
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

  const send = useCallback(async (text: string, confirmed = false) => {
    if (workflowSaid(text)) return; // "show the workflow": the panel, not a message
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
          text, threadId: id, ...(confirmed ? { confirmed } : {}),
          ...(carried.length === 0 ? {} : { attachments: carried }),
          ...(runId === undefined ? {} : { runId }),
          ...(head === undefined ? {} : { head }),
        }),
      });
      const reply = await res.json() as Reply;
      thread.record({ role: "studio", reply });
      if (reply.kind === "refused" || reply.kind === "ask") uploads.reload();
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
    <div className="relative flex h-screen">
      <Sidebar
        threads={threads}
        {...(threadId === undefined ? {} : { currentId: threadId })}
        onNew={() => void thread.start()}
        onPick={thread.open}
        onRename={thread.rename}
        onDelete={thread.remove}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {/* Stays beside the Workflow button while the chat scrolls, and takes no room of its own. */}
      <div className="sticky top-3 z-10 mr-32 h-0 self-end"><CastPanel version={turns.length} /></div>
      <header className="flex items-center justify-end py-4 pl-6 pr-56">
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
          <p className="mb-9 max-w-xl text-center text-sm text-muted-foreground">
            {HOME_LINE}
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
              below={starters(true)}
            />
          </div>
        </main>
      ) : (
        <>
          <main className="flex-1 px-6">
            <div className="mx-auto flex max-w-3xl flex-col gap-5 py-4">
              {turns.map((t: Turn, i: number) => <ChatTurn key={i} turn={t} threadId={threadId}
                onSay={(said, yes) => void send(said, yes)}
                // The server says what came of the rest a moment after the film ends.
                onMade={() => setTimeout(thread.reload, 1500)}
                // Only the newest answer says where the film stands; a replayed older one must not.
                onReply={i !== turns.findLastIndex((x) => x.role === "studio") ? undefined : (r) => {
                  if (r.kind === "staged" && r.head !== undefined) thread.setPosition({ head: r.head });
                  if (r.kind === "refused" || r.kind === "ask") uploads.reload();
                }} />)}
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
                below={starters(false)}
              />
              <p className="mt-2 text-center text-[11px] text-muted-foreground/70">
                Renders take minutes and run on this machine. One at a time.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
    <GraphSide threadId={threadId} runId={runId} version={turns.length} ensureThread={thread.start} onChanged={reload} />
    </div>
  );
}
