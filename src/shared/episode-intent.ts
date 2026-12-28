import type { Episode } from "@shared/episode.ts";
import type { EpisodeOp } from "@shared/episode-ops.ts";
import { castVoices, sceneFromTable, scenesFromTable } from "@shared/episode-tables.ts";
import { voiceNamed } from "@shared/voice-list.ts";

/**
 * An episode's plan in plain words (ADR 0056), with no model, like a recipe's (`recipe-intent.ts`). Each form names a scene
 * and a shot by number, or says "the episode"; anything else is left to the rest of the chat.
 */
export type EpisodeSaid =
  | { readonly kind: "ops"; readonly ops: EpisodeOp[]; readonly notes?: string[] }
  | { readonly kind: "make"; readonly scene?: number }
  | { readonly kind: "join"; readonly anyway: boolean }
  | { readonly kind: "show"; readonly scene?: number }
  | { readonly kind: "approve"; readonly scene?: number; readonly picture?: string };

/** "new episode <id> in <series>", with the plan's table under it or without. */
export function newEpisodeSaid(text: string): { id: string; series: string; title?: string; table: string } | undefined {
  const [first = "", ...rest] = text.trim().split("\n");
  const m = /^(?:a )?new episode\s+([a-z0-9][a-z0-9-]*)(?:\s*[:,]?\s*["“](.+?)["”])?\s+in\s+([a-z0-9][a-z0-9-]*)[.:]?$/iu.exec(first.trim());
  return m === null ? undefined : { id: m[1]!.toLowerCase(), series: m[3]!.toLowerCase(), ...(m[2] === undefined ? {} : { title: m[2] }), table: rest.join("\n") };
}

const shotId = (raw: string): string => { const m = /^(\d+)([a-i]?)$/iu.exec(raw)!; return `${m[1]!.padStart(2, "0")}${m[2]!.toLowerCase()}`; };
const unquoted = (t: string): string => t.trim().replaceAll(/^["“]|["”]$/gu, "").trim();

export function episodeSaid(text: string, e: Episode): EpisodeSaid | undefined {
  const t = text.trim();
  if (t.includes("\n|") || t.startsWith("|")) {
    const scene = /^scene\s+(\d+)\b/iu.exec(t)?.[1];
    if (scene !== undefined) {
      const voices = { ...castVoices(e.series), ...Object.fromEntries(Object.entries(e.people).flatMap(([name, p]) => (p.voice === undefined ? [] : [[name, p.voice]]))) };
      const { shots, bed, problems } = sceneFromTable(t, voices);
      return shots.length === 0 ? undefined : { kind: "ops", ops: [{ op: "shots", scene: Number(scene), shots, ...(bed.length === 0 ? {} : { bed }) }], notes: problems };
    }
    if (!/^(?:the )?(?:plan|scenes)\b/iu.test(t)) return undefined;
    const scenes = scenesFromTable(t);
    return scenes.length === 0 ? undefined : { kind: "ops", ops: scenes.flatMap((s): EpisodeOp[] => {
      const set = { time: s.time, place: s.place, who: s.who, happens: s.happens, mood: s.mood };
      return [...(e.scenes.some((x) => x.n === s.n) ? [] : [{ op: "add-scene" as const, n: s.n, name: s.name, part: s.part }]), { op: "scene" as const, scene: s.n, set }];
    }) };
  }
  if (t.includes("\n")) return undefined;
  const plain = t.replace(/[.!]+$/u, "");

  let m = /^(?:make|build)\s+(?:the\s+)?(?:next\s+scene|scene\s+(\d+))$/iu.exec(plain);
  if (m !== null) return { kind: "make", ...(m[1] === undefined ? {} : { scene: Number(m[1]) }) };
  m = /^join\s+(?:the\s+)?(?:episode|scenes)(\s+anyway)?$/iu.exec(plain);
  if (m !== null) return { kind: "join", anyway: m[1] !== undefined };
  m = /^(?:show|check|read)\s+(?:me\s+)?(?:the\s+episode|scene\s+(\d+))$/iu.exec(plain);
  if (m !== null) return { kind: "show", ...(m[1] === undefined ? {} : { scene: Number(m[1]) }) };
  m = /^approve\s+(?:(?:the\s+)?pictures\s+(?:of|in)\s+scene\s+(\d+)|(?:the\s+)?(?:picture\s+)?([\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)+))$/iu.exec(plain);
  if (m !== null) return { kind: "approve", ...(m[1] === undefined ? { picture: m[2]! } : { scene: Number(m[1]) }) };
  m = /^add\s+(?:a\s+)?scene\s+(\d+)\s*[:,]?\s*(?:called\s+)?["“]?(.+?)["”]?(?:\s+at\s+(.+))?$/iu.exec(plain);
  if (m !== null) return { kind: "ops", ops: [{ op: "add-scene", n: Number(m[1]), name: m[2]!, ...(m[3] === undefined ? {} : { place: m[3] }) }] };
  m = /^(?:remove|delete)\s+(?:shot\s+(\d+[a-i]?)\s+(?:of|in|from)\s+)?scene\s+(\d+)$/iu.exec(plain);
  if (m !== null) return { kind: "ops", ops: [m[1] === undefined ? { op: "remove-scene", scene: Number(m[2]) } : { op: "remove-shot", scene: Number(m[2]), shot: shotId(m[1]) }] };

  m = /^(?:paint|do)\s+scene\s+(\d+),?\s+shot\s+(\d+[a-i]?)\s+again$/iu.exec(plain);
  if (m !== null) {
    const [scene, shot] = [Number(m[1]), shotId(m[2]!)];
    const now = e.scenes.find((s) => s.n === scene)?.shots.find((s) => s.id === shot)?.take ?? 1;
    return { kind: "ops", ops: [{ op: "shot", scene, shot, set: { take: now + 1 } }] };
  }
  m = /^(?:(?:change|set)\s+)?scene\s+(\d+),?\s+shot\s+(\d+[a-i]?)[,:]?\s+(line|feeling|voice|picture|moves|kind|seconds|key words?)\s*(?:to|is|=|:)?\s+(.+)$/iu.exec(t);
  if (m === null) return undefined;
  const [scene, shot, what, said] = [Number(m[1]), shotId(m[2]!), m[3]!.toLowerCase(), unquoted(m[4]!)];
  const set = (changes: Record<string, unknown>): EpisodeSaid => ({ kind: "ops", ops: [{ op: "shot", scene, shot, set: changes }] });
  if (what === "line") return set({ line: said });
  if (what.startsWith("key")) return set({ keys: /^none$/iu.test(said) ? [] : said.split(/\s*,\s*/u) });
  if (what === "voice") return set({ voice: voiceNamed(said)?.id ?? e.people[said]?.voice ?? said });
  if (what === "kind") return set({ kind: said.toUpperCase() });
  if (what === "seconds") return set({ seconds: Number(said) });
  if (what !== "feeling") return set({ [what]: said });
  if (/^(?:none|plain|normal)$/iu.test(said)) return set({ emotion: null, intensity: null });
  const [feeling = "", strength] = said.toLowerCase().split(/\s+/u);
  return set({ emotion: feeling, ...(strength === undefined ? {} : { intensity: Number(strength) }) });
}
