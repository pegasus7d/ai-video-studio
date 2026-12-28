import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { askStudio, why } from "@/lib/ask-studio";

interface Answer { would?: string[]; says?: string[]; started?: boolean }

/**
 * A button that changes the channel (ADR 0057). The first press only asks what would happen and shows it; nothing is sent
 * until the second one, under that list.
 */
export function AskFirst({ label, path, body, yes, canSend, disabled = false, onDone, children }: {
  label: string; path: string; body: Record<string, unknown>; yes: string;
  /** Signed out, the list is shown and there is no second button. */
  canSend: boolean; disabled?: boolean; onDone?: () => void; children?: ReactNode;
}) {
  const [seen, setSeen] = useState<{ would: string[]; body: string }>();
  const [says, setSays] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const asked = JSON.stringify(body);
  // What was agreed to is what is sent: another choice on the page asks again.
  const shown = seen?.body === asked ? seen.would : undefined;

  const send = async (confirmed: boolean): Promise<void> => {
    setBusy(true); setError(undefined); setSays([]);
    try {
      const out = await askStudio<Answer>(path, { ...body, confirmed });
      if (confirmed) { setSeen(undefined); setSays(out.says ?? []); onDone?.(); } else { setSeen({ would: out.would ?? [], body: asked }); if ((out.would ?? []).length === 0) setSays(out.says ?? []); }
    } catch (err) { setError(why(err)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <Button size="sm" variant="outline" disabled={disabled || busy} onClick={() => void send(false)}>{busy && <Loader2 className="h-3 w-3 animate-spin" />} {label}</Button>
      </div>
      {shown !== undefined && shown.length > 0 && (
        <div role="group" aria-label="Before it is done" className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
          <p className="mb-1.5 font-medium">{canSend ? "This will:" : "Signed in, this would:"}</p>
          <ol className="max-h-48 list-decimal space-y-1 overflow-y-auto pl-5 text-muted-foreground">{shown.map((w, i) => <li key={i}>{w}</li>)}</ol>
          <div className="mt-3 flex gap-2">
            {canSend && <Button size="sm" disabled={busy} onClick={() => void send(true)}>{yes}</Button>}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSeen(undefined)}>{canSend ? "Cancel" : "Close"}</Button>
          </div>
        </div>
      )}
      {says.map((s) => <p key={s} role="status" className="text-xs text-muted-foreground">{s}</p>)}
      {error !== undefined && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
