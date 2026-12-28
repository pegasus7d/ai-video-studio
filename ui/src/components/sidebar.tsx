import { useCallback, useEffect, useRef, useState } from "react";
import { PanelLeft, Plus, Search, Tv } from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";
import { ThreadRow } from "@/components/thread-row";
import type { ThreadSummary } from "@/lib/use-thread";
import { groupThreads } from "@/lib/thread-groups";
import { clampWidth, loadWidth, saveWidth } from "@/lib/sidebar-width";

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
  threads, currentId, onNew, onPick, onRename, onDelete,
}: {
  threads: ThreadSummary[];
  currentId?: string | undefined;
  onNew: () => void;
  onPick: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [width, setWidth] = useState(loadWidth);
  const dragging = useRef(false);

  // Dragging is tracked on the WINDOW, not the handle: a fast drag outruns the
  // pointer and leaves the element behind, and the rail would stick mid-resize.
  useEffect(() => {
    // Both event families. Pointer events are the modern API, but a drag driven by
    // automation — or by an older input stack — emits only the mouse ones, and a
    // handle that works for a person and not for a test is a handle nobody can check.
    const move = (e: PointerEvent | MouseEvent) => {
      if (!dragging.current) return;
      e.preventDefault();
      setWidth(clampWidth(e.clientX));
    };
    const up = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setWidth((w) => { saveWidth(w); return w; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("mousemove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("mouseup", up);
    };
  }, []);

  const startDrag = useCallback(() => {
    dragging.current = true;
    // Held on the body so the cursor does not flicker back to a text caret the
    // moment the pointer crosses the content, and so a drag selects nothing.
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, []);

  const nudge = useCallback((e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 32 : 8;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setWidth((w) => {
      const next = clampWidth(w + (e.key === "ArrowRight" ? step : -step));
      saveWidth(next);
      return next;
    });
  }, []);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label="Show sidebar"
        className="group fixed left-3 top-3.5 z-20 grid h-8 w-8 place-items-center rounded-lg
                   text-primary-ink transition hover:bg-muted"
      >
        <Logo className="group-hover:hidden" />
        <PanelLeft className="hidden h-4 w-4 text-foreground group-hover:block" />
      </button>
    );
  }

  const q = query.trim().toLowerCase();
  const shown = q === "" ? threads : threads.filter((t) => t.title.toLowerCase().includes(q));

  return (
    <aside
      style={{ width }}
      className="relative flex shrink-0 flex-col border-r border-border bg-card/30"
    >
      <div className="flex items-center justify-between px-3 py-3">
        <span className="flex items-center gap-2">
          <Logo className="text-primary-ink" />
          <span className="text-sm font-semibold tracking-tight">ai video studio</span>
        </span>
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
        <a href="#/channel" className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground">
          <Tv className="h-3.5 w-3.5" /> Channel
        </a>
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
        {shown.length === 0 ? (
          <p className="px-2 pt-2 text-xs text-muted-foreground/70">
            {threads.length === 0 ? "Nothing yet." : "No match."}
          </p>
        ) : (
          groupThreads(shown, Date.now()).map((group) => (
            <section key={group.label}>
              <p className="px-2 py-2 text-[11px] font-medium uppercase tracking-wider
                            text-muted-foreground">
                {group.label}
              </p>
              {group.threads.map((t) => (
                <ThreadRow
                  key={t.id}
                  thread={t}
                  active={t.id === currentId}
                  onPick={onPick}
                  onRename={onRename}
                  onDelete={onDelete}
                />
              ))}
            </section>
          ))
        )}
      </nav>

      {/* The drag handle sits ON the border, so the thing you aim at is the line you
          see. Four pixels wide: a one-pixel target is a border nobody can grab. */}
      <div
        role="separator"
        aria-label="Sidebar width"
        aria-orientation="vertical"
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={startDrag}
        onMouseDown={startDrag}
        onKeyDown={nudge}
        className="absolute inset-y-0 -right-0.5 z-10 w-1 cursor-col-resize
                   transition-colors hover:bg-primary/40 focus:bg-primary/60 focus:outline-none"
      />

    </aside>
  );
}
