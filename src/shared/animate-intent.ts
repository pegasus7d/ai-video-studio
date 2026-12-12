import type { AnimateLevel } from "@core/config/profile.schema.ts";

/**
 * The animate level in a person's words (ADR 0027), with no model. Deliberately narrow:
 * every phrase names animating, so "a film about the history of animation" is a topic
 * and "hold shot 3 still" stays the camera move it already was.
 */
export type AnimateWords =
  | { kind: "level"; level: AnimateLevel }
  | { kind: "opening"; on: boolean }
  | { kind: "shot"; shot: number; on: boolean };

const SHOT_OFF = /\b(?:don'?t|do\s+not|stop|no\s+longer)\s+animat\w*\s+shot\s+(\d+)\b/iu;
const SHOT_ON = /\banimate\s+shot\s+(\d+)\b|\bmake\s+shot\s+(\d+)\s+(?:move|moving)\b/iu;
const OPENING = /\banimate\s+(?:only\s+)?the\s+(?:opening|first\s+shot|intro)\b/iu;
const ALL = /\banimate\s+(?:it\s+all|everything|all\s+(?:the\s+)?shots|every\s+shot)\b|\bfully\s+animated\b/iu;
const OFF = /\bno\s+animations?\b|\bwithout\s+animation\b|\b(?:don'?t|do\s+not)\s+animate\b(?!\s+shot)|\b(?:turn\s+)?animation\s+off\b|\bturn\s+off\s+(?:the\s+)?animation\b|\bstills\s+only\b/iu;

export function animateIn(text: string): AnimateWords | undefined {
  const t = text.trim();
  const off = SHOT_OFF.exec(t);
  if (off !== null) return { kind: "shot", shot: Number(off[1]), on: false };
  const on = SHOT_ON.exec(t);
  if (on !== null) return { kind: "shot", shot: Number(on[1] ?? on[2]), on: true };
  if (OPENING.test(t)) return { kind: "opening", on: true };
  if (ALL.test(t)) return { kind: "level", level: "all" };
  if (OFF.test(t)) return { kind: "level", level: "off" };
  return undefined;
}

/** A level said as a new film's brief: "animate the opening" there means `hero`. */
export function levelIn(text: string): AnimateLevel | undefined {
  const w = animateIn(text);
  return w?.kind === "level" ? w.level : w?.kind === "opening" ? "hero" : undefined;
}

/** "Rome, animate everything" / "the Nile with no animation": the clause, cut off the topic. */
// A second sentence counts as a clause ("Rome. Animate every shot."), but only a stop
// followed by a space, so "Node.js" stays whole. Trailing stops are not part of the clause.
const CLAUSE = /(?:\s*[,;:—]\s*|[.!?]\s+|\s+(?:with|and|but)\s+)([^,;:—.!?]+)$/iu;
export function withoutAnimateClause(raw: string): { topic: string; level?: AnimateLevel } {
  const topic = raw.replace(/[.!?\s]+$/u, "");
  const m = CLAUSE.exec(topic);
  const level = m === null ? undefined : levelIn(m[1] ?? "");
  return m === null || level === undefined ? { topic } : { topic: topic.slice(0, m.index).trim(), level };
}
