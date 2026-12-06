import { useEffect, useRef, useState } from "react";
import { MessageSquare, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ThreadSummary } from "@/lib/use-thread";

/**
 * One conversation in the rail, with the two things a person must be able to do
 * to it: rename it, and get rid of it.
 *
 * The title is written by the machine from the first thing asked, which is a good
 * guess and only a guess — sixty characters of a sentence is not a name. And a rail
 * that only ever grows is one nobody can read: seventeen rows reading "The last
 * climb of Mallory and Irvi…" is a list of nothing.
 *
 * Delete asks once. There is no undo in the rail and a misclick there would cost a
 * conversation, so the second press is the real one — the shape ChatGPT settled on
 * for the same reason. It is deliberately NOT a browser confirm(): a modal dialog
 * blocks the page, and this one can live inside the row.
 */
export function ThreadRow({
  thread, active, onPick, onRename, onDelete,
}: {
  thread: ThreadSummary;
  active: boolean;
  onPick: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(thread.title);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) box.current?.select(); }, [editing]);

  const close = (): void => { setMenu(false); setConfirming(false); };

  const commit = (): void => {
    const next = draft.trim();
    setEditing(false);
    // A blank title is not a rename: the empty string already means "not named
    // yet", and the chat route would name it again from the first message.
    if (next !== "" && next !== thread.title) onRename(thread.id, next);
  };

  if (editing) {
    return (
      <div className="px-2 py-1">
        <input
          ref={box}
          aria-label="New title"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") { setDraft(thread.title); setEditing(false); }
          }}
          className="w-full rounded-lg border border-primary/50 bg-card px-2 py-1.5 text-[13px]
                     focus:outline-none"
        />
      </div>
    );
  }

  const shown = thread.title === "" ? "New video" : thread.title;

  return (
    <div
      onClick={() => onPick(thread.id)}
      onMouseLeave={close}
      className={cn(
        "group relative flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 transition",
        active ? "bg-muted" : "hover:bg-muted/60",
      )}
    >
      <MessageSquare className="h-3 w-3 shrink-0 text-muted-foreground" />
      <span
        title={shown}
        className={cn(
          "min-w-0 flex-1 truncate text-[13px]",
          thread.title === "" && "text-muted-foreground",
        )}
      >
        {shown}
      </span>

      <button
        aria-label="Conversation options"
        // Without this the click reaches the row and opens the very conversation
        // you were about to delete.
        onClick={(e) => { e.stopPropagation(); setMenu((m) => !m); setConfirming(false); }}
        className={cn(
          "grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted-foreground",
          "transition hover:bg-background hover:text-foreground",
          menu ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        )}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>

      {menu && (
        <div
          onClick={(e) => e.stopPropagation()}
          // bg-card, and opaque on purpose: this floats over the rows beneath it.
          className="absolute right-1 top-9 z-30 w-40 overflow-hidden rounded-xl border
                     border-border bg-card py-1 shadow-lg"
        >
          <button
            onClick={() => { setDraft(thread.title); setEditing(true); close(); }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px]
                       transition hover:bg-muted"
          >
            <Pencil className="h-3 w-3" /> Rename
          </button>
          <button
            onClick={() => (confirming ? onDelete(thread.id) : setConfirming(true))}
            className={cn(
              "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition",
              confirming ? "bg-destructive/15 text-destructive" : "text-destructive hover:bg-muted",
            )}
          >
            <Trash2 className="h-3 w-3" /> {confirming ? "Delete this?" : "Delete"}
          </button>
        </div>
      )}
    </div>
  );
}
