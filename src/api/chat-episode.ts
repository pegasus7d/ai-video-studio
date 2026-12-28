import type { Answered } from "@api/answered.ts";
import { type Act, type EpisodeOptions, makeScene, scenesNow, startJoin } from "@api/episode-act.ts";
import type { Db } from "@core/db/client.ts";
import { appendMessage, messagesFor } from "@core/thread-store.ts";
import { Episode, episodeIds, hashOf, loadEpisode, picturesOf, said as wrong, saveEpisode } from "@shared/episode.ts";
import { episodeSaid, newEpisodeSaid } from "@shared/episode-intent.ts";
import { changeEpisode, type EpisodeOp } from "@shared/episode-ops.ts";
import { scenesFromTable } from "@shared/episode-tables.ts";
import { seriesIds } from "@shared/cast.ts";

/**
 * The chat's half of an episode (ADR 0056): words become the ops the panel makes, or start what its buttons start. Undefined
 * when the words are about something else.
 */
export async function episodeReply(db: Db, threadId: string, text: string, o: EpisodeOptions & { confirmed?: boolean } = {}): Promise<Answered | undefined> {
  const answer = (body: Record<string, unknown>, status: Answered["status"] = 200): Answered => {
    appendMessage(db, { threadId, role: "studio", payload: JSON.stringify(body) });
    return { status, body };
  };
  const refused = (reason: string, status: 400 | 409 = 400): Answered => answer({ kind: "refused", reason }, status);

  const fresh = newEpisodeSaid(text);
  if (fresh !== undefined) {
    if (episodeIds(o.root).includes(fresh.id)) return refused(`There is an episode ${fresh.id} already.`);
    if (!seriesIds(o.seriesRoot).includes(fresh.series)) return refused(`There is no series ${fresh.series}; there is ${seriesIds(o.seriesRoot).join(", ")}.`);
    const made = Episode.safeParse({ id: fresh.id, title: fresh.title ?? fresh.id, series: fresh.series, scenes: scenesFromTable(fresh.table) });
    if (!made.success) return refused(wrong(made.error));
    saveEpisode(made.data, o.root);
    const { scenes } = made.data;
    return answer({ kind: "episode", id: fresh.id, says: `${fresh.id} is there${scenes.length === 0 ? ". Paste its plan, a row a scene, after the word \"plan\"" : ` with ${scenes.length} scenes`}. Paste a scene's shots after "scene ${scenes[0]?.n ?? 1}:"; its pictures go into episodes/${fresh.id}/pictures/.` });
  }

  const ids = episodeIds(o.root);
  if (ids.length === 0) return undefined;
  // The one this conversation is about; else the only one there is.
  const spoken = messagesFor(db, threadId).flatMap((m) => { const p = JSON.parse(m.payload) as { kind?: string; id?: string }; return p.kind === "episode" && p.id !== undefined && ids.includes(p.id) ? [p.id] : []; }).at(-1);
  const named = ids.find((x) => new RegExp(`\\b(?:of|in|for)\\s+${x}[.!]?$`, "iu").test(text.trim()));
  const words = named === undefined ? text : text.trim().replace(new RegExp(`\\s+(?:of|in|for)\\s+${named}[.!]?$`, "iu"), "");
  const id = named ?? spoken ?? ids[0]!;
  const e = loadEpisode(id, o.root), said = episodeSaid(words, e);
  if (said === undefined) return undefined;
  if (named === undefined && spoken === undefined && ids.length > 1) return refused(`Which episode? Say it with "in ${ids[0]!}"; there is ${ids.join(", ")}.`);

  const acted = (a: Act): Answered => {
    if ("ask" in a) return answer({ kind: "estimate", says: a.ask.says, units: a.ask.units, minutes: a.ask.minutes, text });
    if (!a.ok) return refused(a.says, a.status);
    return a.runId === undefined ? answer({ kind: "episode", id, says: a.says }) : answer({ kind: "run", runId: a.runId, topic: a.says }, 202);
  };
  const change = (ops: EpisodeOp[], notes: ReadonlyArray<string> = []): Answered => {
    // Twenty at a time is a guard on what one caller sends; a long plan is one change all the same.
    const says: string[] = [];
    for (let i = 0; i < ops.length; i += 20) {
      const done = changeEpisode(id, ops.slice(i, i + 20), o.root);
      if (!done.ok) return refused(done.message);
      says.push(...done.described);
    }
    return answer({ kind: "episode", id, says: [...says, ...notes].join("\n") });
  };
  // Its words were understood, so what goes wrong now is its answer, not another reading of them.
  try { switch (said.kind) {
    case "ops": return change(said.ops, said.notes);
    case "make": return acted(await makeScene(id, said.scene, o));
    case "join": return acted(await startJoin(id, { ...o, anyway: said.anyway }));
    case "approve": {
      const pictures = picturesOf(e, o.root, o.seriesRoot);
      const wanted = said.picture === undefined ? [...new Set(e.scenes.find((s) => s.n === said.scene)?.shots.map((s) => s.picture))] : [said.picture];
      const gone = wanted.find((n) => pictures[n] === undefined);
      if (wanted.length === 0 || gone !== undefined) return refused(gone === undefined ? `Scene ${said.scene} has no pictures.` : `There is no picture called ${gone}.`);
      return change(wanted.map((picture) => ({ op: "approve", picture, hash: hashOf(pictures[picture]!) })));
    }
    case "show": {
      const scenes = scenesNow(e, o).filter((s) => said.scene === undefined || s.n === said.scene);
      if (scenes.length === 0) return refused(`There is no scene ${said.scene}.`);
      return answer({ kind: "episode", id, says: scenes.flatMap((s) => [`Scene ${s.n}, ${s.name}: ${s.state}`, ...(said.scene === undefined ? [] : [...s.problems.map((p) => `  ${p.what}`), ...(s.film?.findings ?? []).map((f) => `  at ${(f.atMs / 1000).toFixed(1)} s: ${f.what}`)])]).join("\n") });
    }
  } } catch (err) { return refused(err instanceof Error ? err.message : String(err)); }
}
