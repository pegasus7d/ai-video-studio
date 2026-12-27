import { useRef, useState, type ReactNode } from "react";
import { ArrowUp, Film, Loader2, Music, Image as ImageIcon, Paperclip, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Below } from "@/components/starters";

export interface Attachment {
  name: string;
  kind: "image" | "audio" | "video";
  bytes: number;
}

const ICON = { image: ImageIcon, audio: Music, video: Film } as const;

/** Where the server serves an upload's bytes; an image is shown, not just named. */
export const uploadUrl = (threadId: string, name: string): string =>
  `/api/threads/${threadId}/uploads/${encodeURIComponent(name)}/raw`;

/** Sizes people read: 2.0 MB, not 2097152. */
function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The composer, in the shape people already know from Claude and Gemini: one
 * rounded field that grows with the text, the send button inside it on the right.
 *
 * It is the only control on the page. Everything the product does is reachable by
 * typing, so anything else beside it would be a second way to do the same thing.
 */
export function Composer({
  onSubmit, busy, autoFocus, placeholder, attachments = [], onAttach, onDetach, threadId, below,
}: {
  /** Chips under the box, lent what they need to write in it. */
  below?: (b: Below) => ReactNode;
  /** With it, an attached image shows as a thumbnail. */
  threadId?: string | undefined;
  onSubmit: (text: string) => void;
  busy: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  /** What is already attached to this conversation. */
  attachments?: ReadonlyArray<Attachment>;
  onAttach?: (files: File[]) => void;
  onDetach?: (name: string) => void;
}) {
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const take = (list: FileList | null | undefined): void => {
    const files = [...(list ?? [])];
    if (files.length > 0) onAttach?.(files);
  };

  const send = (): void => {
    const t = text.trim();
    if (t === "" || busy) return;
    onSubmit(t);
    setText("");
    if (area.current !== null) area.current.style.height = "auto";
  };

  const fill = (t: string): void => { setText(t); area.current?.focus(); };

  return (
    <>
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer?.files); }}
      className={cn(
        "group relative rounded-[1.75rem] border border-border bg-card/80 backdrop-blur",
        "shadow-lg shadow-black/20 transition focus-within:border-primary/50",
        // Dragging a face onto the box is what people try first; saying "yes, here"
        // is the difference between that working and feeling broken.
        over && "border-primary/70 bg-card",
      )}
    >
      {attachments.length > 0 && (
        <div data-attachments="" className="flex flex-wrap gap-1.5 px-4 pt-3">
          {attachments.map((a) => {
            const Icon = ICON[a.kind];
            return (
              <span
                key={a.name}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/60
                           py-1 pl-2 pr-1 text-xs"
              >
                {a.kind === "image" && threadId !== undefined
                  ? <img src={uploadUrl(threadId, a.name)} alt={a.name} className="h-10 w-10 shrink-0 rounded object-cover" />
                  : <Icon className="h-3 w-3 shrink-0 text-muted-foreground" />}
                <span className="max-w-[12rem] truncate">{a.name}</span>
                <span className="text-muted-foreground">{size(a.bytes)}</span>
                <button
                  onClick={() => onDetach?.(a.name)}
                  aria-label={`Remove ${a.name}`}
                  className="grid h-4 w-4 place-items-center rounded text-muted-foreground
                             transition hover:bg-background hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
      <textarea
        ref={area}
        rows={1}
        value={text}
        autoFocus={autoFocus === true}
        disabled={busy}
        placeholder={placeholder ?? "Describe a video, or an edit…"}
        onChange={(e) => {
          setText(e.target.value);
          // Grow with the text, to a point — the Claude/Gemini behaviour.
          e.target.style.height = "auto";
          e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
        }}
        onKeyDown={(e) => {
          // Enter sends, Shift+Enter is a newline. The convention people already have.
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
        }}
        className={cn(
          "w-full resize-none bg-transparent py-4 pl-12 pr-14 text-[15px] leading-relaxed",
          "placeholder:text-muted-foreground/70 focus:outline-none disabled:opacity-60",
        )}
      />

      <button
        onClick={send}
        disabled={busy || text.trim() === ""}
        aria-label="Send"
        className={cn(
          "absolute bottom-2.5 right-2.5 grid h-9 w-9 place-items-center rounded-full transition",
          text.trim() === "" || busy
            ? "bg-muted text-muted-foreground"
            : "bg-primary text-primary-foreground hover:opacity-90",
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
      </button>

      {/*
        A file attached here is not decoration: the image stage matches a beat to a
        photograph by the WORDS IN ITS FILENAME, so peter-parker.jpg is what puts
        that face in every scene naming him.
      */}
      <input
        ref={picker}
        type="file"
        multiple
        aria-label="Attach images, audio or video"
        accept="image/*,audio/*,video/*"
        onChange={(e) => { take(e.target.files); e.target.value = ""; }}
        className="sr-only"
      />
      <button
        onClick={() => picker.current?.click()}
        disabled={busy}
        aria-label="Attach a file"
        title="Attach images, audio or video"
        className={cn(
          "absolute bottom-3.5 left-3 grid h-8 w-8 place-items-center rounded-full",
          "text-muted-foreground transition hover:bg-muted hover:text-foreground",
          "disabled:opacity-40",
        )}
      >
        <Paperclip className="h-4 w-4" />
      </button>
    </div>
    {below?.({ attachments, typed: text.trim() !== "", fill, pick: () => picker.current?.click() })}
    </>
  );
}
