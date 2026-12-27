import { useCallback, useEffect, useState } from "react";
import type { RecipeOp, RecipeView } from "@/lib/recipe-types";

/**
 * The open thread's recipe (ADR 0045). The server folds it from the thread's messages, so this
 * asks again whenever the conversation grows: a chat edit redraws the graph with no second channel.
 */
export interface UseRecipe {
  view: RecipeView | undefined;
  recipes: string[];
  /** Why the last change by hand was refused. */
  error: string | undefined;
  apply: (ops: RecipeOp[]) => void;
  pick: (id: string) => void;
  save: (id: string) => void;
}

export function useRecipe(
  threadId: string | undefined, version: number,
  o: { ensureThread: () => Promise<string>; onChanged: () => void },
): UseRecipe {
  const [view, setView] = useState<RecipeView>();
  const [recipes, setRecipes] = useState<string[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let live = true;
    // A thread that does not exist yet has no messages, so it shows the default recipe.
    void fetch(`/api/threads/${threadId ?? "new"}/recipe`)
      .then((r) => r.json() as Promise<RecipeView>)
      .then((v) => { if (live && v.graph !== undefined) setView(v); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [threadId, version]);

  const listRecipes = useCallback(() => {
    void fetch("/api/recipes").then((r) => r.json() as Promise<{ recipes: string[] }>)
      .then((b) => setRecipes(b.recipes)).catch(() => undefined);
  }, []);
  useEffect(listRecipes, [listRecipes]);

  const { ensureThread, onChanged } = o;
  const post = useCallback(async (path: string, body: unknown) => {
    const id = threadId ?? await ensureThread();
    const res = await fetch(`/api/threads/${id}/recipe/${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const out = await res.json() as Partial<RecipeView> & { error?: string };
    setError(res.ok ? undefined : out.error ?? "That was refused.");
    if (res.ok && out.graph !== undefined) setView(out as RecipeView);
    // The change is a message: reading the thread again is what shows it in the chat.
    if (res.ok) { onChanged(); listRecipes(); }
  }, [threadId, ensureThread, onChanged, listRecipes]);

  return {
    view, recipes, error,
    apply: (ops) => void post("ops", { ops }),
    pick: (id) => void post("base", { id }),
    save: (id) => void post("save", { id }),
  };
}
