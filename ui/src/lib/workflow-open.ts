import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Whether the workflow panel is open (owner, 2026-12-27). Closed until asked for: the start page
 * is the chat alone. It opens on its button, by itself when a film starts running, and when the
 * chat is asked to show it; the last choice is remembered.
 */
const KEY = "avs.workflow.open";
const EVENT = "avs:workflow";

export function useWorkflowOpen(run: { runId: string; status: string } | undefined): { open: boolean; set: (open: boolean) => void } {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) === "1");
  const set = useCallback((next: boolean) => { localStorage.setItem(KEY, next ? "1" : "0"); setOpen(next); }, []);

  // Once a film: closing the panel while it runs is a choice, and the next tick must not undo it.
  const shown = useRef<string>(undefined);
  const running = run?.status === "running" ? run.runId : undefined;
  useEffect(() => {
    if (running === undefined || shown.current === running) return;
    shown.current = running;
    set(true);
  }, [running, set]);

  useEffect(() => {
    const on = (e: Event): void => set((e as CustomEvent<boolean>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [set]);
  return { open, set };
}

/** "show the workflow" / "hide the workflow", said in the chat: true when the words were that, and it is done. */
export function workflowSaid(text: string): boolean {
  const m = /^(show|open|hide|close)\s+(?:me\s+)?(?:the\s+)?(?:workflow|graph|pipeline|steps)[.!]?$/iu.exec(text.trim());
  if (m === null) return false;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: /^(?:show|open)$/iu.test(m[1]!) }));
  return true;
}
