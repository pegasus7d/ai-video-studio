import { useEffect, useState } from "react";
import { Setting } from "@/components/setting-field";

/**
 * A ComfyUI workflow on a step (ADR 0045, milestone 2): drop one in as it is, and the things its
 * author put on the canvas to be changed are the step's settings, by the names they gave them.
 */
interface Slot { name: string; label: string; type: "picture" | "clip" | "sound" | "text" | "number" | "boolean"; default: string | number | boolean }
interface Found { inputs: Slot[]; settings: Slot[]; outputs: string[] }

export function WorkflowSlots({ path, values, onSet, onDropped }: {
  path: string; values: Record<string, unknown>;
  onSet: (name: string, value: string | number | boolean) => void;
  /** A workflow was dropped in and saved: the path the step should now name. */
  onDropped: (path: string) => void;
}) {
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    void fetch(`/api/workflows/slots?path=${encodeURIComponent(path)}`)
      .then((r) => (r.ok ? r.json() as Promise<Found> : undefined))
      .then((f) => { if (live) setFound(f); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [path]);

  const drop = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    try {
      const res = await fetch("/api/workflows", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: file.name, workflow: JSON.parse(await file.text()) as unknown }),
      });
      const out = await res.json() as { path?: string; error?: string };
      setError(res.ok ? undefined : out.error ?? "That file was refused.");
      if (res.ok && out.path !== undefined) onDropped(out.path);
    } catch {
      setError("That file is not JSON.");
    }
  };

  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-border pt-2">
      <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        Use another ComfyUI workflow
        <input type="file" accept=".json,application/json" aria-label="ComfyUI workflow file" className="max-w-44 text-[11px]"
               onChange={(e) => void drop(e.target.files?.[0])} />
      </label>
      {error !== undefined && <p role="alert" className="rounded-md border border-destructive/40 px-2 py-1.5 text-xs">{error}</p>}
      {found !== undefined && found.inputs.length + found.settings.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          takes {found.inputs.map((i) => `a ${i.type}`).join(", ") || "nothing"} · makes {found.outputs.map((o) => `a ${o}`).join(", ") || "nothing"}
        </p>
      )}
      {found?.settings.map((s) => (
        <Setting key={s.name} name={s.name} schema={{ type: s.type === "text" ? "string" : s.type }}
                 value={values[s.name] ?? s.default} onSet={(value) => onSet(s.name, value)} />
      ))}
    </div>
  );
}
