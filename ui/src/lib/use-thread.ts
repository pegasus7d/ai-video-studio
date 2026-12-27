import { useCallback, useEffect, useState } from "react";
import type { Attachment } from "@/components/composer";
import type { Reply, Turn } from "@/lib/chat-types";

/**
 * The conversation, on the server.
 *
 * It was localStorage, which gave one conversation per browser — not history. A
 * thread owns many messages and spans many runs: a generate, several edits, several
 * renders. The browser remembers only WHICH thread is open; everything said in it
 * comes back from the server, and every card inside rebuilds its own live state
 * from the manifest.
 */
const OPEN_KEY = "avs.thread.open";

/** Each chat has its own address (`#/t/<id>`), so a reload, a bookmark or a second
 *  tab opens that chat; localStorage only covers a bare `/`. */
export const threadHash = (id: string): string => `#/t/${id}`;
export function threadFromHash(hash: string): string | undefined {
  return /^#\/t\/([^/]+)$/u.exec(hash)?.[1];
}

export interface ThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
}

export interface UseThread {
  threadId: string | undefined;
  turns: Turn[];
  runId: string | undefined;
  head: string | undefined;
  threads: ThreadSummary[];
  open: (id: string) => void;
  start: () => Promise<string>;
  record: (turn: Turn) => void;
  setPosition: (next: { runId?: string | undefined; head?: string | undefined }) => void;
  refreshThreads: () => void;
  /** Reads the open chat again: an answer can come on its own, after a film is made. */
  reload: () => void;
  rename: (id: string, title: string) => void;
  remove: (id: string) => void;
}

/** Rebuild where the thread stands from what was said in it. */
function positionOf(turns: Turn[]): { runId?: string | undefined; head?: string | undefined } {
  let runId: string | undefined;
  let head: string | undefined;
  for (const t of turns) {
    if (t.role !== "studio") continue;
    const r = t.reply;
    if (r.kind === "run") { runId = r.runId; head = undefined; }
    if (r.kind === "staged") head = r.head;
    if (r.kind === "thinking") head = r.head ?? head;
    if (r.kind === "head") head = r.head ?? undefined;
  }
  return { ...(runId === undefined ? {} : { runId }), ...(head === undefined ? {} : { head }) };
}

export function useThread(): UseThread {
  const [threadId, setThreadId] = useState<string | undefined>(
    () => threadFromHash(window.location.hash) ?? localStorage.getItem(OPEN_KEY) ?? undefined,
  );

  // A pasted link, or back/forward between chats, opens that chat.
  useEffect(() => {
    const on = (): void => { const id = threadFromHash(window.location.hash); if (id !== undefined) setThreadId(id); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [position, setPos] = useState<{ runId?: string | undefined; head?: string | undefined }>({});

  const refreshThreads = useCallback(() => {
    void fetch("/api/threads")
      .then((r) => r.json() as Promise<{ threads: ThreadSummary[] }>)
      .then((b) => setThreads(b.threads))
      .catch(() => undefined);
  }, []);

  useEffect(refreshThreads, [refreshThreads]);

  const reload = useCallback(() => {
    if (threadId === undefined) return;
    void fetch(`/api/threads/${threadId}/messages`)
      .then((r) => r.json() as Promise<{ messages: Array<{ role: string; payload: unknown; at?: number }> }>)
      .then((b) => {
        const replayed: Turn[] = b.messages.map((m) => {
          if (m.role !== "you") return { role: "studio", reply: m.payload as Reply };
          // Files were stored whole on the message, so replay shows the same chips.
          const said = m.payload as { text: string; attachments?: Attachment[] };
          return said.attachments === undefined || said.attachments.length === 0
            ? { role: "you", text: said.text, at: m.at }
            : { role: "you", text: said.text, attachments: said.attachments, at: m.at };
        });
        setTurns(replayed);
        setPos(positionOf(replayed));
      })
      .catch(() => undefined);
  }, [threadId]);

  // Replay whichever thread is open.
  useEffect(() => {
    if (threadId === undefined) { setTurns([]); setPos({}); return; }
    localStorage.setItem(OPEN_KEY, threadId);
    if (threadFromHash(window.location.hash) !== threadId && !window.location.hash.startsWith("#/runs/")) {
      window.location.hash = threadHash(threadId);
    }
    reload();
  }, [threadId, reload]);

  // Replay whichever thread is open.
  useEffect(() => {
    if (threadId === undefined) { setTurns([]); setPos({}); return; }
    localStorage.setItem(OPEN_KEY, threadId);
    if (threadFromHash(window.location.hash) !== threadId && !window.location.hash.startsWith("#/runs/")) {
      window.location.hash = threadHash(threadId);
    }
    reload();
  }, [threadId, reload]);

  return {
    threadId, turns, threads,
    runId: position.runId, head: position.head,
    open: setThreadId,
    start: async () => {
      const res = await fetch("/api/threads", { method: "POST" });
      const { id } = await res.json() as { id: string };
      setThreadId(id);
      setTurns([]);
      setPos({});
      refreshThreads();
      return id;
    },
    record: (turn) => setTurns((t) => [...t, turn]),
    setPosition: (next) => setPos((p) => ({ ...p, ...next })),
    refreshThreads, reload,

    // Both update the rail optimistically and then refetch. The rail is the thing
    // being acted on, so it has to move under the press; the refetch is what makes
    // the server the truth a second later.
    rename: (id, title) => {
      setThreads((ts) => ts.map((t) => (t.id === id ? { ...t, title } : t)));
      void fetch(`/api/threads/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
      }).then(refreshThreads).catch(refreshThreads);
    },

    remove: (id) => {
      setThreads((ts) => ts.filter((t) => t.id !== id));
      // Deleting the conversation you are reading leaves the page on it otherwise:
      // a thread that is gone from the rail but still on screen.
      if (id === threadId) {
        localStorage.removeItem(OPEN_KEY);
        setThreadId(undefined);
        history.replaceState(null, "", window.location.pathname);
      }
      void fetch(`/api/threads/${id}`, { method: "DELETE" })
        .then(refreshThreads).catch(refreshThreads);
    },
  };
}
