import type { RecipeOp } from "@core/recipe.ts";
import type { RecipeGraph } from "@core/recipe-graph.ts";
import { captionsIn } from "@shared/caption-intent.ts";

/**
 * A recipe change said in plain words (ADR 0045), with no model: a render holds the memory a
 * model would need (docs/11-chat.md). Read against the graph, so "takes" finds the node that
 * has takes, and words that name nothing in it fall through to the rest of the chat.
 */
export type RecipeSaid =
  | { readonly kind: "ops"; readonly ops: RecipeOp[] }
  | { readonly kind: "save"; readonly id: string }
  | { readonly kind: "base"; readonly id: string };

const ALIAS: Record<string, string> = {
  upscale: "finish", upscaling: "finish", finishing: "finish", voice: "tts", narration: "tts",
  captions: "stt", subtitles: "stt", pictures: "image", images: "image", stills: "image",
};
const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };

const value = (raw: string): string | number | boolean => {
  const t = raw.trim();
  if (t in COUNT) return COUNT[t]!;
  if (t === "true" || t === "false") return t === "true";
  return /^-?\d+(?:\.\d+)?$/u.test(t) ? Number(t) : t;
};

export function recipeSaid(text: string, graph: RecipeGraph): RecipeSaid | undefined {
  // "turn off captions" is about what the film draws, not about the node that hears the words.
  if (captionsIn(text) !== undefined) return undefined;
  const t = text.trim().toLowerCase().replace(/[.!]+$/u, "");
  const nodeOf = (word: string): string | undefined => {
    const w = word.trim().replace(/^the\s+/u, "");
    return graph.nodes.find((n) => n.id === (ALIAS[w] ?? w))?.id;
  };
  const ops = (...list: RecipeOp[]): RecipeSaid => ({ kind: "ops", ops: list });
  /** The tool, among the nodes that run, that has this setting. */
  const set = (word: string, raw: string): RecipeSaid | undefined => {
    for (const n of graph.nodes.filter((x) => x.on)) for (const s of n.settings) {
      const key = Object.keys(s.values).find((k) => k.toLowerCase() === word || k.toLowerCase() === `${word}s`);
      if (key !== undefined) return ops({ op: "set", provider: s.provider, key, value: value(raw) });
    }
    return undefined;
  };

  let m = /^save(?:\s+(?:this|it|the recipe))?\s+as\s+([a-z0-9][a-z0-9-]*)$/u.exec(t);
  if (m !== null) return { kind: "save", id: m[1]! };
  m = /^(?:use|load|switch to)\s+(?:the\s+)?([\w-]+)\s+recipe$/u.exec(t);
  if (m !== null) return { kind: "base", id: m[1]! };

  const front = /^(?:turn|switch)\s+(on|off)\s+(.+)$/u.exec(t) ?? /^(enable|disable)\s+(.+)$/u.exec(t);
  const back = /^(?:turn|switch)\s+(.+?)\s+(on|off)$/u.exec(t);
  const flip = front !== null ? [front[1]!, front[2]!] : back !== null ? [back[2]!, back[1]!] : undefined;
  if (flip !== undefined) {
    const node = nodeOf(flip[1]!);
    return node === undefined ? undefined : ops({ op: flip[0] === "on" || flip[0] === "enable" ? "on" : "off", node });
  }

  m = /^use\s+(\S+)\s+for\s+(.+)$/u.exec(t);
  if (m !== null) {
    const node = graph.nodes.find((n) => n.id === nodeOf(m![2]!));
    const tool = node?.offered.find((id) => id === m![1] || id.split("/")[1]?.startsWith(m![1]!) === true);
    return node === undefined || tool === undefined ? undefined : ops({ op: "tool", node: node.id, tools: [tool] });
  }

  m = /^(cut|unwire|disconnect|wire|connect)\s+(.+?)\s+(?:from|to|into)\s+(.+)$/u.exec(t);
  if (m !== null) {
    const [from, to] = [nodeOf(m[2]!), nodeOf(m[3]!)];
    if (from === undefined || to === undefined) return undefined;
    return ops({ op: m[1] === "wire" || m[1] === "connect" ? "wire" : "unwire", from, to });
  }

  m = /^set\s+(\w+)\s+to\s+(.+)$/u.exec(t);
  if (m !== null) return set(m[1]!, m[2]!);
  m = /^(?:use\s+|only\s+)?(\d+|one|two|three|four)\s+(\w+)$/u.exec(t);
  return m === null ? undefined : set(m[2]!, m[1]!);
}
