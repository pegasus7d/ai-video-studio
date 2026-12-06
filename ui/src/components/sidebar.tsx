import { useState } from "react";
import { MessageSquare, PanelLeft, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ThreadSummary } from "@/lib/use-thread";

/**
 * The left rail, in the shape people already know: new chat at the top, what you
 * have made below it, most recent first.
 *
 * It lists CONVERSATIONS, which is the unit a person works in: one spans a generate,
 * several edits and several renders. Listing runs was the wrong grain — it showed
 * the machine's unit of work rather than the person's.
 *
 * There is no separate history page, because the rail IS the history — the shape
 * Claude, ChatGPT and Gemini all settled on. A second page listing the same things
 * is a second place to look for one thing.
 */
export function Sidebar({
  threads, currentId, onNew, onPick,
}: {
  threads: ThreadSummary[];
  currentId?: string | undefined;
  onNew: () => void;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Show sidebar"
        className="fixed left-3 top-3.5 z-20 grid h-8 w-8 place-items-center rounded-lg
                   text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        <PanelLeft className="h-4 w-4" />
      </button>
    );
  }

  const q = query.trim().toLowerCase();
  const shown = q === "" ? threads : threads.filter((t) => t.title.toLowerCase().includes(q));

  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-r border-border bg-card/30">
      <div className="flex items-center justify-between px-3 py-3">
        <span className="text-sm font-semibold tracking-tight">ai video studio</span>
        <button
          onClick={() => setOpen(false)}
          aria-label="Hide sidebar"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground
                     transition hover:bg-muted hover:text-foreground"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-3 pb-2">
        <button
          onClick={onNew}
          className={cn(
            "flex w-full items-center gap-2 rounded-xl border border-border bg-card px-3 py-2",
            "text-sm transition hover:border-primary/40",
          )}
        >
          <Plus className="h-3.5 w-3.5" /> New video
        </button>
      </div>

      {threads.length > 6 && (
        <div className="relative px-3 pb-1">
          <Search className="absolute left-[1.375rem] top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-full rounded-lg border border-border bg-card/60 py-1.5 pl-7 pr-2 text-xs
                       placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none"
          />
        </div>
      )}

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <p className="px-2 py-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Recent
        </p>
        {shown.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground/70">
            {threads.length === 0 ? "Nothing yet." : "No match."}
          </p>
        ) : (
          shown.map((t) => (
            <button
              key={t.id}
              onClick={() => onPick(t.id)}
              title={t.title === "" ? "New video" : t.title}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition",
                t.id === currentId ? "bg-muted" : "hover:bg-muted/60",
              )}
            >
              <MessageSquare className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className={cn(
                "min-w-0 flex-1 truncate text-[13px]",
                t.title === "" && "text-muted-foreground",
              )}>
                {t.title === "" ? "New video" : t.title}
              </span>
            </button>
          ))
        )}
      </nav>

    </aside>
  );
}
