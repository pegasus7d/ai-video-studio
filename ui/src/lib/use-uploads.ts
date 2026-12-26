import { useCallback, useEffect, useState } from "react";
import type { Attachment } from "@/components/composer";

/**
 * Files attached to the open conversation.
 *
 * They belong to the THREAD, not to a message: you attach a face once and every
 * render in that conversation uses it. The server copies them into each run's own
 * fixture, so detaching one later cannot change a video that already exists.
 *
 * The list always comes back from the server rather than being patched locally —
 * the server is the one that knows what a file was renamed to on the way in
 * (`safeName`), and guessing that here would show a name that is not on disk.
 */
export interface UseUploads {
  attachments: Attachment[];
  attach: (files: File[]) => Promise<string[]>;
  detach: (name: string) => void;
  /**
   * The message took them. Clears the composer WITHOUT deleting anything: the run
   * that message started still needs the bytes, and the `uploads` rows stay as the
   * record of what was attached and when.
   */
  consume: () => void;
  /** Asks the server again: a refused message gives its files back. */
  reload: () => void;
}

export function useUploads(
  threadId: string | undefined,
  ensureThread: () => Promise<string>,
): UseUploads {
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const load = useCallback((id: string) => {
    void fetch(`/api/threads/${id}/uploads`)
      .then((r) => r.json() as Promise<{ uploads: Attachment[] }>)
      .then((b) => setAttachments(b.uploads))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (threadId === undefined) { setAttachments([]); return; }
    load(threadId);
  }, [threadId, load]);

  return {
    attachments,

    /** Returns anything the server refused, so the chat can say so out loud. */
    attach: async (files) => {
      // A file can be attached before a word is typed, and it still needs somewhere
      // to live — so the conversation is created now rather than at first message.
      const id = threadId ?? await ensureThread();
      const body = new FormData();
      for (const f of files) body.append("file", f);
      try {
        const res = await fetch(`/api/threads/${id}/uploads`, { method: "POST", body });
        const out = await res.json() as { refused?: string[]; error?: string };
        load(id);
        if (out.error !== undefined && (out.refused ?? []).length === 0) return [out.error];
        return out.refused ?? [];
      } catch {
        return ["The studio did not answer. Is `bun run ui` still running?"];
      }
    },

    consume: () => setAttachments([]),
    reload: () => { if (threadId !== undefined) load(threadId); },

    detach: (name) => {
      if (threadId === undefined) return;
      setAttachments((a) => a.filter((f) => f.name !== name));
      void fetch(`/api/threads/${threadId}/uploads/${encodeURIComponent(name)}`, {
        method: "DELETE",
      }).then(() => load(threadId)).catch(() => load(threadId));
    },
  };
}
