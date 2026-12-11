import { z } from "zod";
import { loadBlocks, type BlockManifest, type BlockVariable } from "@core/block.ts";
import { defineTool } from "@core/tool.ts";

/**
 * Which block fits, as manifests (plan 07 S5, ADR 0022).
 *
 * A model never reads a block's HTML; it reads this. Each variable comes back as one
 * line saying its role, its type, its range and its default, which is everything an
 * `overlay` op may say about it and everything `checkOp` will hold it to.
 *
 * Ranked by plain word overlap: tags count most, then the name, then the description.
 * ponytail: word overlap over six blocks; embeddings only if the directory grows past
 * what a few tags can tell apart, measured on the `motion` corpus first.
 */
const STOP = new Set(["the", "and", "for", "with", "this", "that", "its", "as", "by", "it", "of", "on", "in", "to", "a", "an", "what", "how"]);
const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/u).filter((w) => w.length > 1 && !STOP.has(w));
// "climbed" finds nothing, "number" finds "numbers": a crude stem, both ways.
const same = (a: string, b: string): boolean => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a)));

function score(m: BlockManifest, query: string[]): number {
  const hits = (pool: string[]) => query.filter((q) => pool.some((w) => same(q, w))).length;
  return 3 * hits(m.tags.flatMap(words)) + 2 * hits(words(`${m.id} ${m.title}`)) + hits(words(m.description));
}

function describe(v: BlockVariable): string {
  const range = v.type === "number" ? ` ${v.min}..${v.max}` : v.type === "text" ? ` ≤${v.maxLength} chars` : v.type === "enum" ? ` ${v.options.join("|")}` : "";
  return `${v.role} ${v.type}${range}, default ${String(v.default)}`;
}

export default defineTool({
  meta: {
    name: "find_block",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "Up to five motion-graphics blocks matching a few words, with what each lets you fill.",
  },
  input: z.strictObject({
    query: z.string().describe("What the block is for, in a few words: 'a person's name', 'compare four numbers'."),
    role: z.enum(["content", "style", "layout"]).optional()
      .describe("Only blocks with a variable of this role."),
  }),
  output: z.strictObject({
    blocks: z.array(z.strictObject({
      id: z.string(), title: z.string(), description: z.string(),
      seconds: z.string(), canvas: z.string(), syncPoints: z.array(z.string()),
      variables: z.record(z.string(), z.string()),
    })).max(5),
  }),
  run: ({ query, role }) => {
    const q = words(query);
    const ranked = [...loadBlocks().values()]
      .map((b) => b.manifest)
      .filter((m) => role === undefined || Object.values(m.variables).some((v) => v.role === role))
      .map((m) => ({ m, s: score(m, q) }))
      .sort((a, b) => b.s - a.s || a.m.id.localeCompare(b.m.id));
    return {
      blocks: ranked.slice(0, 5).map(({ m }) => ({
        id: m.id, title: m.title, description: m.description,
        seconds: `${m.duration.min}..${m.duration.max}`,
        canvas: m.canvas === "any" ? "any" : m.canvas.join(", "),
        syncPoints: Object.keys(m.syncPoints),
        variables: Object.fromEntries(Object.entries(m.variables).map(([k, v]) => [k, describe(v)])),
      })),
    };
  },
});
