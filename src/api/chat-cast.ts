import type { Answered } from "@api/answered.ts";
import type { Db } from "@core/db/client.ts";
import { appendMessage } from "@core/thread-store.ts";
import { castOf, castProblem, NARRATOR, seriesIds, setCast } from "@shared/cast.ts";
import { castSaid } from "@shared/cast-intent.ts";
import { loadSeries } from "@shared/series.ts";
import { restyle } from "@shared/voice-style.ts";

/**
 * The chat's half of the cast (ADR 0051): words become the same change the panel makes, answered in one line with a
 * sample to play. Undefined when the words are about something else.
 */
export function castReply(db: Db, threadId: string, text: string, root?: string): Answered | undefined {
  const all = seriesIds(root).map((id) => ({ id, series: loadSeries(id, root) }));
  const said = castSaid(text, all.flatMap(({ series }) => Object.keys(series.characters)));
  if (said === undefined) return undefined;
  const answer = (body: Record<string, unknown>): Answered => {
    appendMessage(db, { threadId, role: "studio", payload: JSON.stringify(body) });
    return { status: 200, body };
  };
  if (said.kind === "refused") return answer({ kind: "refused", reason: said.says });
  // ponytail: a name in two series is the first one's, and the narrator the first series'; ask which when there are two of either.
  const { id, series } = all.find((s) => said.who in s.series.characters) ?? all[0]!;
  const row = castOf(series).find((r) => r.who === said.who)!;
  const done = setCast(id, said.kind === "voice" ? said : { who: said.who, style: restyle(row.style, said.word, said.how) }, root);
  if (!done.ok) return answer({ kind: "refused", reason: done.says });
  const now = loadSeries(id, root);
  const { voices, style } = castOf(now).find((r) => r.who === said.who)!;
  const voice = said.kind === "voice" ? said.voice : voices.hi ?? voices.en ?? "Ritvik";
  // Only a clash this change is part of: another pair's is not what was asked about.
  const clash = said.kind === "style" || said.who === NARRATOR ? undefined : castProblem(now, Object.entries(now.characters).filter(([, c]) => JSON.stringify(c.voice)?.includes(voice)).map(([who]) => who), voices.hi === voice ? "hi" : "en");
  return answer({ kind: "cast", says: [done.says, ...(clash === undefined ? [] : [clash])].join(" "), voice, style });
}
