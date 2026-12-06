import { useState } from "react";
import { CornerDownLeft, Loader2 } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

/**
 * Where you type the edit.
 *
 * Submit is Cmd+Enter rather than Enter: an instruction is often two clauses long and
 * losing one to a stray newline is worse than the extra key.
 */
export function PromptBox({
  onSubmit, busy, disabled, hint,
}: {
  onSubmit: (instruction: string) => void;
  busy: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const [text, setText] = useState("");
  const send = (): void => {
    const t = text.trim();
    if (t === "" || busy) return;
    onSubmit(t);
    setText("");
  };

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        rows={2}
        value={text}
        disabled={disabled === true || busy}
        placeholder={'make shot 2 seven seconds · cut shot 4 · shot 6 zoom in · in shot 2 change "a" to "b"'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); send(); }
        }}
      />
      <div className="flex items-center gap-2">
        <Button onClick={send} disabled={disabled === true || busy || text.trim() === ""}>
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <CornerDownLeft className="h-3 w-3" />}
          {busy ? "resolving" : "Stage edit"}
        </Button>
        {hint !== undefined && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
    </div>
  );
}
