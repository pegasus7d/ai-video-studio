import { parseInstruction, type ShotFacts } from "@shared/edit-parse.ts";
import { reshapeIn, SHAPE_TRAILING, shapeIn, type Shape } from "@shared/shape-intent.ts";
import type { NarratedOp as EditOp } from "@core/edits.ts";
import type { AnimateLevel, Captions } from "@core/config/profile.schema.ts";
import { animateIn, levelIn, withoutAnimateClause, type AnimateWords } from "@shared/animate-intent.ts";
import { captionsAsked, captionsIn, uncaptioned } from "@shared/caption-intent.ts";
import { hasDevanagari, languageIn, narrationIn } from "@shared/narration.ts";

/**
 * One text box, many jobs: generate a video, edit a shot, show something, explain
 * something. This decides which, deterministically, with no model.
 *
 * It runs FIRST and the model is asked only what is left, for a reason specific to
 * this machine: a render holds FLUX's 6.5 GB for ten to thirty minutes and the
 * brain will not fit beside it (each wants most of the Governor's 11 GB). So a model-based
 * router is unavailable most of the time someone is looking at the screen, and
 * whatever this handles unaided is what the product actually feels like.
 *
 * `unknown` is a real answer, not a failure. A false positive costs a render and
 * then a bisect to find which instruction caused it; a miss costs one clarifying
 * sentence.
 */
export interface IntentContext {
  /** Shots of the run being edited, if any. Empty when there is nothing to edit. */
  readonly shots: ReadonlyArray<ShotFacts>;
  /** Whether the thread is standing on a run at all. */
  readonly hasRun: boolean;
}

export type Intent =
  | {
      kind: "generate"; topic: string; animated: boolean;
      /** Target length, when the person said one. Unset means the caller's default. */
      minutes?: number;
      /** How many images, i.e. how many beats. Unset means one per sentence. */
      images?: number;
      /** The shape the words ask for; `ask` when they contradict each other. */
      format: Shape | "ask";
      /** The animate level the words set (ADR 0027); unset means the profile's. */
      animate?: AnimateLevel;
      /** ISO 639-1 from "a hindi reel" or a Devanagari narration, and the owner's narration (ADR 0032). */
      language?: string; narration?: string; captions?: Captions;
    }
  | { kind: "reshape"; format: Shape }
  | { kind: "captions"; show: Captions }
  | { kind: "edit"; op: EditOp }
  /** One sentence, several ops: "animate everything" on a finished film marks every shot. */
  | { kind: "edits"; ops: EditOp[] }
  | { kind: "render" }
  | { kind: "frames" }
  | { kind: "shots" }
  | { kind: "undo" }
  | { kind: "check" }
  | { kind: "explain" }
  | { kind: "unknown" };

/** `make a video about X`, `/run X`. The topic is what follows, never the whole line. */
const GENERATE = [
  /^\/run\s+(.+)$/isu,
  // Up to six modifier words between the article and the noun, so "a 10 second
  // animated reel" needs no new alternative every time someone adds an adjective.
  /^(?:please\s+)?(?:make|create|generate|build)\s+(?:me\s+)?(?:a|an)?\s*(?:[\p{L}\p{M}\p{N}:-]+\s+){0,6}?(?:short|video|documentary|film|clip|animation|cartoon|reel|tiktok|story|stories|scene)s?\s*(?:(?:with\s+[\w\s]*?)?\b(?:about|on|covering)\s+|:\s*)(.+)$/isu,
] as const;

/** Number words up to sixty, which is as far as anyone counts out loud here. */
const COUNTS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60,
};

const numberIn = (word: string): number | undefined => {
  const digits = /^\d+$/u.test(word) ? Number(word) : undefined;
  return digits ?? COUNTS[word.toLowerCase()];
};

/** "10 second", "two minute", "thirty-second". Only before the topic. */
const LENGTH = /\b(\d+|[a-z]+)[\s-]*(seconds?|secs?|minutes?|mins?)\b/iu;

/** "with three images", "5 shots". Anywhere, since people put it at either end. */
const IMAGES = /\b(?:with\s+)?(\d+|[a-z]+)\s+(?:images?|shots?|scenes?|pictures?)\b/iu;

/**
 * "using these images", "with the photos I uploaded": a pointer at the attachments,
 * which are the brief, not the subject. It made "how a rocket reaches orbit using"
 * a topic (run_mxkcsqwb). Only at the end, and only with a picture noun or
 * these/those, so "painting with these colours" and "using photos as evidence" stay.
 */
const PICS = String.raw`(?:images?|photos?|photographs?|pictures?|pics?|stills?)`;
const ATTACHED = new RegExp(
  String.raw`[\s,]+(?:using|with|from|in)\s+(?:(?:these|those)(?:\s+(?:attached|uploaded))?(?:\s+${PICS})?` +
  String.raw`|(?:the|my|our|attached|uploaded)(?:\s+(?:attached|uploaded))?\s+${PICS})` +
  String.raw`(?:\s+(?:i|we)\s+(?:uploaded|attached|sent|shared))?\s*$`, "iu");
const withoutAttached = (topic: string): string => topic.replace(ATTACHED, "").trim();

/** "Draw this, do not photograph it" — only BEFORE the topic: "the history of animation" is stills. */
const ANIMATED = /\b(animated|moving|kinetic|animation|motion\s+graphics)\b/iu;

const SHOW_FRAMES = /^\/frames$|\b(?:show|see|view)\b.*\bframes?\b/iu;
const SHOW_SHOTS = /^\/shots$|\b(?:show|see|list|view)\b.*\bshots?\b/iu;
/** "What is wrong with it": the film check, for a person in a chat window, not a terminal. */
const CHECK = /^\/check$|^(?:check|review)\b(?!\s+(?:out|back))|what(?:'s| is| is wrong|s wrong)\b.*\b(?:wrong|up)\b|^how is it\b/iu;

const RENDER = /^\/render$|^(?:render|go ahead|do it|ship it)\b|^render it\b/iu;
const UNDO = /^\/undo$|^undo\b/iu;
const EXPLAIN = /^\/why$|\b(?:why|how long)\b.*\b(?:slow|take|took)\b|\bwhy is this slow\b/iu;

/**
 * The brief, read out of the sentence: subject, renderer, length, image count.
 *
 * Everything except the subject is taken from the words BEFORE it, or from a
 * trailing clause. That distinction is the whole care here — "a video about the
 * history of animation" is a film about animation made of stills, and "the three
 * gorges dam" is a subject, not a request for three images.
 */
function generateFrom(said: string, spoken: string): Intent {
  const prefix = said.slice(0, said.length - spoken.length);
  // The narration first: it may hold anything, "images" and "vertical" included.
  const { topic: rawTopic, narration } = narrationIn(spoken);
  const language = languageIn(prefix) ?? (narration !== undefined && hasDevanagari(narration) ? "hi" : undefined);

  // A trailing "with three images" belongs to the brief, not the subject.
  // The attachment phrase goes first: "these images" would otherwise read as a count.
  const captions = captionsAsked(prefix, rawTopic);
  const bare = withoutAttached(uncaptioned(rawTopic));
  const trailing = /\s+(?:with\s+)?(\d+|[a-z]+)\s+(?:images?|shots?|scenes?|pictures?)\s*$/iu.exec(bare);
  const counted = withoutAttached(trailing === null ? bare : bare.slice(0, trailing.index).trim());
  const shaped = SHAPE_TRAILING.exec(counted);
  const { topic, level } = withoutAnimateClause(shaped === null ? counted : counted.slice(0, shaped.index).trim());
  const animate = level ?? levelIn(prefix);

  const lengthIn = LENGTH.exec(prefix);
  const lengthValue = lengthIn === null ? undefined : numberIn(lengthIn[1] ?? "");
  const minutes = lengthValue === undefined
    ? (/\breels?\b|\bshorts?\b/iu.test(prefix) ? 0.5 : undefined)
    : /^min/iu.test(lengthIn?.[2] ?? "") ? lengthValue : lengthValue / 60;

  const countIn = trailing ?? IMAGES.exec(prefix);
  const images = countIn === null ? undefined : numberIn(countIn[1] ?? "");

  return {
    kind: "generate", topic,
    animated: ANIMATED.test(prefix),
    format: shapeIn(`${prefix} ${shaped?.[0] ?? ""}`),
    ...(minutes === undefined ? {} : { minutes }),
    ...(images === undefined ? {} : { images }),
    ...(animate === undefined ? {} : { animate }),
    ...(language === undefined ? {} : { language }),
    ...(narration === undefined ? {} : { narration }), ...(captions === undefined ? {} : { captions }),
  };
}

/** Animate words on a finished film, as ops on its shots; undefined for a shot it does not have. */
function animateOps(w: AnimateWords, shots: IntentContext["shots"]): EditOp[] | undefined {
  const mark = (id: string | undefined, on: boolean): EditOp[] | undefined => (id === undefined ? undefined : [{ op: "animate", shot: id, on }]);
  if (w.kind === "shot") return mark(shots[w.shot - 1]?.id, w.on);
  if (w.kind === "opening" || w.level === "hero") return mark(shots[0]?.id, w.kind === "opening" ? w.on : true);
  return shots.length === 0 ? undefined : shots.map((s) => ({ op: "animate", shot: s.id, on: w.level === "all" }));
}

export function routeIntent(input: string, ctx: IntentContext): Intent {
  const t = input.trim();
  if (t === "") return { kind: "unknown" };
  // Generation first: "make a video about X" names a shot number often enough
  // ("about shot glasses") that letting the edit parser see it first would be wrong.
  for (const pattern of GENERATE) {
    const m = pattern.exec(t);
    const topic = m?.[1]?.trim();
    if (topic !== undefined && topic !== "") return generateFrom(t, topic);
  }

  const show = captionsIn(t);
  if (show !== undefined) return { kind: "captions", show };
  // Everything below acts on a run. Without one they are not those intents at all —
  // "render it" with nothing to render is a misunderstanding, not a command.
  if (!ctx.hasRun) return { kind: "unknown" };

  const reshape = reshapeIn(t);
  if (reshape !== undefined) return { kind: "reshape", format: reshape };

  const words = animateIn(t);
  if (words !== undefined) {
    const ops = animateOps(words, ctx.shots);
    if (ops === undefined) return { kind: "unknown" };
    return words.kind === "shot" ? { kind: "edit", op: ops[0]! } : { kind: "edits", ops };
  }

  if (CHECK.test(t)) return { kind: "check" };
  if (UNDO.test(t)) return { kind: "undo" };
  if (RENDER.test(t)) return { kind: "render" };
  if (SHOW_FRAMES.test(t)) return { kind: "frames" };
  if (SHOW_SHOTS.test(t)) return { kind: "shots" };
  if (EXPLAIN.test(t)) return { kind: "explain" };

  // Last, because it is the most specific: it already refuses anything without a
  // shot number and a parseable change, and that refusal is what we want to inherit.
  const op = parseInstruction(t, ctx.shots);
  return op === undefined ? { kind: "unknown" } : { kind: "edit", op };
}
