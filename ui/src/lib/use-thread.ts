import { useEffect, useState } from "react";
import type { Turn } from "@/lib/chat-types";

/**
 * The conversation, kept across reloads.
 *
 * localStorage rather than a table, deliberately and for now: a turn holds only
 * references (a runId, a node id), and everything they point at already lives in the
 * manifest. So a reload rebuilds the real state from the server and the browser only
 * remembers the ORDER things were said in. When threads need to be shared between
 * machines or survive a cleared browser, this becomes a table — and the shape does
 * not change, because it is already references.
 */
const KEY = "avs.thread.v1";

export interface Thread {
  turns: Turn[];
  runId?: string;
  head?: string;
}

function read(): Thread {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return { turns: [] };
    const parsed = JSON.parse(raw) as Thread;
    return Array.isArray(parsed.turns) ? parsed : { turns: [] };
  } catch {
    // A corrupt or foreign value should cost an empty chat, never a blank screen.
    return { turns: [] };
  }
}

export function useThread(): [Thread, (next: Thread) => void, () => void] {
  const [thread, setThread] = useState<Thread>(read);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(thread));
    } catch {
      // Quota or private mode: losing persistence is not worth losing the session.
    }
  }, [thread]);

  const clear = (): void => {
    setThread({ turns: [] });
    try { localStorage.removeItem(KEY); } catch { /* as above */ }
  };

  return [thread, setThread, clear];
}
