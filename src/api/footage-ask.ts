import type { ClipOpInput } from "@core/clip-ops.ts";
import type { Captions } from "@core/config/profile.schema.ts";
import { captionsBeside } from "@shared/caption-intent.ts";
import { clipWords, orderOf } from "@shared/clip-intent.ts";
import { orientationIn } from "@shared/shape-intent.ts";
import { kindOf } from "@api/upload-kinds.ts";

/**
 * A message that carries clips is about those clips, whatever its verb (ADR 0023): a
 * footage film, in the order the words give or the order attached. Decided before the
 * router, which has no idea of attachments and read "join these" as an edit of nothing
 * and "make a video from these clips" as a topic. Pure, like `chat-reply.ts`.
 */
export type FootageAsk =
  | {
      kind: "film"; clips: string[]; format: "short" | "long" | "auto";
      /** What the words settle without a model: rendered with the film. */
      ops: ClipOpInput[];
      /** What they do not: the cutter's first instruction once the film exists. */
      rest: string;
      captions?: Captions | undefined;
      /** Sounds attached: nothing in a footage film plays them yet. */
      unused: string[];
    }
  | { kind: "ask"; question: string }
  | { kind: "refused"; reason: string };

const NEW_FILM = /\b(?:join|combine|merge|stitch|concatenate|make|create|build)\b/iu;

export function footageAsk(o: {
  text: string; attachments: ReadonlyArray<string>; hasRun: boolean; busy: boolean;
}): FootageAsk | undefined {
  const of = (kind: string): string[] => o.attachments.filter((a) => kindOf(a) === kind);
  const videos = of("video");
  if (videos.length === 0) return undefined;
  if (of("image").length > 0) {
    return { kind: "ask", question: "You sent clips and pictures together. Should I join the clips, or make a narrated film from the pictures? Send that kind on its own and I will start." };
  }
  if (o.hasRun && !NEW_FILM.test(o.text)) {
    return { kind: "refused", reason: "I cannot add a clip to a film that is already made. Attach all its clips in one message and say “join these”, and I will make a new one." };
  }
  if (o.busy) return { kind: "refused", reason: "A render is already going; one at a time on this machine." };
  const clips = orderOf(o.text, videos);
  // The ids ingest will give them: their number is their place in the order.
  const { captions, rest: said } = captionsBeside(o.text);
  const { ops, rest } = clipWords(said, clips.map((_, i) => `clip-${String(i).padStart(4, "0")}`), clips);
  return { kind: "film", clips, format: orientationIn(o.text) ?? "auto", ops, rest, ...(captions === undefined ? {} : { captions }), unused: of("audio") };
}
