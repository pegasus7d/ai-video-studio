import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { ChatTurn } from "@/components/chat-turn";
import { PromptBox } from "@/components/prompt-box";
import type { Reply, Turn } from "@/lib/chat-types";

/**
 * The whole product, from one box.
 *
 * Everything is a turn in the stream — generating, editing, rendering, looking at
 * frames. The run card inside a turn subscribes to its run, so a message posted
 * fifteen minutes ago is still telling the truth now rather than showing what was
 * true when it was posted.
 */
const SUGGESTIONS = [
  "make a video about the Antikythera mechanism",
  "make shot 2 seven seconds",
  "cut shot 4",
  "show me the frames",
];

export function ChatPage() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState<string>();
  const [head, setHead] = useState<string>();
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);

  const send = useCallback(async (text: string) => {
    setTurns((t) => [...t, { role: "you", text }]);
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
      setTurns((t) => [...t, { role: "studio", reply }]);

      // The thread stands somewhere: a new run, or a new head after an edit.
      if (reply.kind === "run") { setRunId(reply.runId); setHead(undefined); }
      if (reply.kind === "staged") setHead(reply.head);
      if (reply.kind === "head") setHead(reply.head ?? undefined);
    } finally {
      setBusy(false);
    }
  }, [runId, head]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col px-5">
      <header className="py-6">
        <h1 className="text-xl font-semibold tracking-tight">ai video studio</h1>
        <p className="mono text-xs text-muted-foreground">
          {runId === undefined ? "local · type what you want" : `${runId}${head === undefined ? "" : " · edited"}`}
        </p>
      </header>

      <div className="flex-1 space-y-3 pb-4">
        {turns.length === 0 && (
          <div className="py-10">
            <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5" /> Try one of these
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="rounded-full border border-border bg-card px-3 py-1.5 text-xs
                             text-muted-foreground hover:border-primary/50 hover:text-foreground"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => <ChatTurn key={i} turn={t} />)}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 bg-background/95 py-4 backdrop-blur">
        <PromptBox onSubmit={(t) => void send(t)} busy={busy} />
      </div>
    </main>
  );
}
