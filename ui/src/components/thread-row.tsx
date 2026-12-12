import { useEffect, useRef, useState } from "react";
import { Bug, Link2, MessageSquare, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { shortTime } from "@/lib/thread-groups";
import { threadHash, type ThreadSummary } from "@/lib/use-thread";

/**
 * One conversation in the rail, with the two things a person must be able to do
 * to it: rename it, and get rid of it.
 *
 * The title is written by the machine from the first thing asked, which is a good
 * guess and only a guess — sixty characters of a sentence is not a name. And a rail
 * that only ever grows is one nobody can read: seventeen rows reading "The last
 * climb of Mallory and Irvi…" is a list of nothing.
 *
 * The menu is Radix, not a div and a useState. The hand-rolled one had no outside
 * click, no Escape, no keyboard and no animation; it appeared and disappeared, which
 * reads as a repaint rather than a menu.
 *
 * Delete asks once. There is no undo in the rail and a misclick there would cost a
 * conversation, so the second press is the real one — the shape ChatGPT settled on
 * for the same reason. It is deliberately NOT a browser confirm(): a modal dialog
 * blocks the page, and this question belongs in the menu that asked it.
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
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(thread.title);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) box.current?.select(); }, [editing]);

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
      className={cn(
        "group relative flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 transition",
        active || open ? "bg-muted" : "hover:bg-muted/60",
      )}
    >
      <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 self-start text-muted-foreground" />

      {/* Title over time, as one block. Beside the title the stamp sits against the
          far edge — at a wide rail that is a hand's width from the words it belongs
          to, and reads as a separate column rather than as part of the row. */}
      <span className="min-w-0 flex-1">
        <span
          data-thread-title
          title={shown}
          className={cn(
            "block truncate text-[13px] leading-tight",
            thread.title === "" && "text-muted-foreground",
          )}
        >
          {shown}
        </span>
        <span
          data-thread-time
          className="block text-[10px] leading-tight tabular-nums text-muted-foreground/50"
        >
          {shortTime(thread.updatedAt, Date.now())}
        </span>
      </span>

      <DropdownMenu
        open={open}
        onOpenChange={(next) => { setOpen(next); if (!next) setConfirming(false); }}
      >
        <DropdownMenuTrigger
          aria-label="Conversation options"
          // Without this the press reaches the row and opens the very conversation
          // you were about to delete.
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className={cn(
            "grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted-foreground",
            "outline-none transition hover:bg-background hover:text-foreground",
            open ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
          )}
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          onClick={(e) => e.stopPropagation()}
        >
          <DropdownMenuItem
            onSelect={() => { setDraft(thread.title); setEditing(true); }}
          >
            <Pencil className="h-3 w-3" /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { void navigator.clipboard.writeText(`${window.location.origin}/${threadHash(thread.id)}`); }}>
            <Link2 className="h-3 w-3" /> Copy link
          </DropdownMenuItem>
          {/* The same report as `avs chat`: every turn, every run, problems last. */}
          <DropdownMenuItem onSelect={() => { window.open(`/api/threads/${thread.id}/debug?format=text`, "_blank"); }}>
            <Bug className="h-3 w-3" /> Debug this chat
          </DropdownMenuItem>
          <DropdownMenuItem
            // The first press must NOT close the menu, or the question it asks
            // would vanish with it.
            onSelect={(e) => {
              if (!confirming) { e.preventDefault(); setConfirming(true); return; }
              onDelete(thread.id);
            }}
            className={cn(
              "text-destructive",
              confirming && "bg-destructive/15 focus:bg-destructive/20 data-[highlighted]:bg-destructive/20",
            )}
          >
            <Trash2 className="h-3 w-3" /> {confirming ? "Delete this?" : "Delete"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
