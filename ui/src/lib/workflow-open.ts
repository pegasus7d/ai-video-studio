import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Whether the workflow panel is open (owner, 2026-12-27). Closed until asked for: the start page
 * is the chat alone. It opens on its button, by itself when a film starts running, and when the
 * chat is asked to show it. The last choice is kept only while the page is open: it used to be
 * kept in the browser, and then a restart showed the start page with the panel already open.
 */
let kept = false;
const EVENT = "avs:workflow";

/** One film's steps, on one card of them: a film in the chat may not be the newest. */
export interface Asked { readonly runId: string; readonly step?: string | undefined }
interface Said { readonly open: boolean; readonly asked?: Asked | undefined }

/** Open or close the panel from anywhere on the page. */
export function openWorkflow(open: boolean, asked?: Asked): void {
  window.dispatchEvent(new CustomEvent<Said>(EVENT, { detail: { open, asked } }));
}

/** The film somebody asked to see, until the panel is closed or the chat's own film (`runId`) changes. */
export function useAsked(runId: string | undefined): Asked | undefined {
  const [asked, setAsked] = useState<Asked>();
  useEffect(() => setAsked(undefined), [runId]);
  useEffect(() => {
    const on = (e: Event): void => setAsked((e as CustomEvent<Said>).detail.asked);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return asked;
}

export function useWorkflowOpen(
  run: { runId: string; status: string } | undefined,
  /** The start page, with no chat open: arriving there closes the panel. */
  start = false,
): { open: boolean; set: (open: boolean) => void } {
  const [open, setOpen] = useState(() => kept && !start);
  const set = useCallback((next: boolean) => { kept = next; setOpen(next); }, []);
  useEffect(() => { if (start) set(false); }, [start, set]);

  // Once a film: closing the panel while it runs is a choice, and the next tick must not undo it.
  const shown = useRef<string>(undefined);
  const running = run?.status === "running" ? run.runId : undefined;
  useEffect(() => {
    if (running === undefined || shown.current === running) return;
    shown.current = running;
    set(true);
  }, [running, set]);

  useEffect(() => {
    const on = (e: Event): void => set((e as CustomEvent<Said>).detail.open);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [set]);
  return { open, set };
}

/** "show the workflow" / "hide the workflow", said in the chat: true when the words were that, and it is done. */
export function workflowSaid(text: string): boolean {
  const m = /^(show|open|hide|close)\s+(?:me\s+)?(?:the\s+)?(?:workflow|graph|pipeline|steps)[.!]?$/iu.exec(text.trim());
  if (m === null) return false;
  openWorkflow(/^(?:show|open)$/iu.test(m[1]!));
  return true;
}
