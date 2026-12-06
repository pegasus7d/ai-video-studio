import { useRef, useState } from "react";
import { ArrowUp, Loader2, Paperclip } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The composer, in the shape people already know from Claude and Gemini: one
 * rounded field that grows with the text, the send button inside it on the right.
 *
 * It is the only control on the page. Everything the product does is reachable by
 * typing, so anything else beside it would be a second way to do the same thing.
 */
export function Composer({
  onSubmit, busy, autoFocus, placeholder,
}: {
  onSubmit: (text: string) => void;
  busy: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);

  const send = (): void => {
    const t = text.trim();
    if (t === "" || busy) return;
    onSubmit(t);
    setText("");
    if (area.current !== null) area.current.style.height = "auto";
  };

  return (
    <div className={cn(
      "group relative rounded-[1.75rem] border border-border bg-card/80 backdrop-blur",
      "shadow-lg shadow-black/20 transition focus-within:border-primary/50",
    )}>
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
          "w-full resize-none bg-transparent py-4 pl-5 pr-14 text-[15px] leading-relaxed",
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

      <span className="pointer-events-none absolute bottom-4 left-5 hidden">
        <Paperclip className="h-4 w-4" />
      </span>
    </div>
  );
}
