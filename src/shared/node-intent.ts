import type { RecipeOp } from "@core/recipe.ts";
import type { RecipeGraph } from "@core/recipe-graph.ts";
import { findWorkflow, opForWorkflow } from "@shared/workflow-node.ts";

/**
 * Adding, removing and naming steps in plain words (ADR 0049), with no model, read against the
 * graph: "add another finish step", "remove the second finish step", "rename finish 2 to Sharper".
 */
const ALIAS: Record<string, string> = {
  upscale: "finish", upscaling: "finish", finishing: "finish", voice: "tts", voices: "tts", narration: "tts",
  captions: "stt", subtitles: "stt", picture: "image", pictures: "image", images: "image", stills: "image",
  story: "script", shots: "beats", edit: "compose", "final film": "render", film: "render",
};
const NTH: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, "1st": 1, "2nd": 2, "3rd": 3, "4th": 4 };

const bare = (word: string): string => word.trim().toLowerCase().replace(/^the\s+/u, "");
const kindOf = (word: string): string => ALIAS[word] ?? word;

/** The node a person means: its id, its everyday name, "finish 2", "the second finish step", or the name it was given. */
export function nodeNamed(word: string, graph: RecipeGraph): string | undefined {
  const w = bare(word);
  const named = graph.nodes.find((n) => n.name !== undefined && [w, w.replace(/\s+(?:step|node)$/u, "")].includes(n.name.toLowerCase()));
  if (named !== undefined) return named.id;
  const plain = w.replace(/\s+(?:step|node)$/u, "");
  const front = /^(\S+)\s+(.+)$/u.exec(plain);
  const back = /^(.+?)\s+(\d)$/u.exec(plain);
  const [what, n] = front !== null && front[1]! in NTH ? [front[2]!, NTH[front[1]!]!] : back !== null ? [back[1]!, Number(back[2])] : [plain, 1];
  const id = n === 1 ? kindOf(what) : `${kindOf(what)}-${n}`;
  return graph.nodes.find((x) => x.id === id)?.id;
}

/** "add the upscale workflow after video", "add a second video step that uses the upscale workflow": the file by its name, the place by the step. */
function workflowSaid(t: string, graph: RecipeGraph): RecipeOp[] | string | undefined {
  const m = /^(?:add|put|use)\s+(?:the\s+|a\s+)?(.+?)\s+workflow\s+after\s+(.+)$/u.exec(t);
  const n = /^add\s+(?:another|one more|a second|a third|an|a)\s+(.+?)\s+(?:step|node)\s+(?:that uses|using|with)\s+(?:the\s+|a\s+)?(.+?)\s+workflow$/u.exec(t);
  const [name, where] = m !== null ? [m[1]!, m[2]!] : n !== null ? [n[2]!, n[1]!] : [];
  if (name === undefined || where === undefined) return undefined;
  // "a second video step": after the last step of that kind.
  const kind = kindOf(bare(where).replace(/\s+(?:step|node)$/u, ""));
  const after = m !== null ? nodeNamed(where, graph) : graph.nodes.filter((x) => (x.kind ?? x.id) === kind).at(-1)?.id;
  if (after === undefined) return undefined;
  const path = findWorkflow(name);
  if (path === undefined) return `there is no workflow called ${name}; drop its file on a + in the workflow panel first`;
  const op = opForWorkflow(path, after);
  return typeof op === "string" ? op : [op];
}

/** Ops, or a refusal in words, or undefined when the words are about something else. */
export function nodeSaid(text: string, graph: RecipeGraph): RecipeOp[] | string | undefined {
  const raw = text.trim().replace(/[.!]+$/u, "");
  const t = raw.toLowerCase();
  const flow = workflowSaid(t, graph);
  if (flow !== undefined) return flow;

  let m = /^(?:remove|delete|drop)\s+(.+)$/u.exec(t);
  if (m !== null) {
    const node = nodeNamed(m[1]!, graph);
    return node === undefined ? undefined : [{ op: "remove-node", node }];
  }
  m = /^(?:duplicate|copy)\s+(.+)$/u.exec(t);
  if (m !== null) {
    const node = nodeNamed(m[1]!, graph);
    return node === undefined ? undefined : [{ op: "add-node", like: node, after: node }];
  }
  m = /^rename\s+(.+?)\s+(?:to|as)\s+(.+)$/u.exec(t);
  if (m !== null) {
    const node = nodeNamed(m[1]!, graph);
    return node === undefined ? undefined : [{ op: "rename", node, to: raw.slice(raw.length - m[2]!.length) }];
  }
  if (t.startsWith("call ")) {
    // "call the second finish step Sharper": the longest start that names a node, and the rest is its name.
    const words = raw.slice(5).split(/\s+/u);
    for (let i = words.length - 1; i > 0; i--) {
      const node = nodeNamed(words.slice(0, i).join(" "), graph);
      if (node !== undefined) return [{ op: "rename", node, to: words.slice(i).join(" ") }];
    }
    return undefined;
  }

  m = /^add\s+(another|one more|a second|a third|a fourth|an|a)\s+(.+?)(?:\s+(?:step|node))?(?:\s+after\s+(.+?))?(?:\s+(?:that uses|using|with)\s+(.+))?$/u.exec(t);
  if (m === null) return undefined;
  const kind = kindOf(bare(m[2]!));
  const same = graph.nodes.filter((n) => (n.kind ?? n.id) === kind);
  if (same.length === 0) return undefined;
  const after = m[3] === undefined ? undefined : nodeNamed(m[3], graph);
  if (m[3] !== undefined && after === undefined) return undefined;
  const tool = m[4] === undefined ? undefined : same[0]!.offered.find((id) => id === m![4] || id.split("/")[1]?.startsWith(m![4]!) === true);
  if (m[4] !== undefined && tool === undefined) return undefined;
  const tools = tool === undefined ? {} : { tools: [tool] };
  // "another": a copy of the last one there is, after it. "a finish step after video": a new one, where it was put.
  const last = same.at(-1)!.id;
  return [after === undefined ? { op: "add-node", like: last, after: last, ...tools } : { op: "add-node", kind, after, ...tools }];
}
