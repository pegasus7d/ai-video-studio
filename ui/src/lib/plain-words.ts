import { plainNode, STEPS } from "@/lib/steps";
import type { OpAbout, RecipeNode, RecipeOp } from "@/lib/recipe-types";

/** The panel's and the chat's plain words for tools, nodes, settings and recipe changes (owner, 2026-12-27). */
const spent = (units: number): string => (units === 0 ? "no Colab units" : units < 0.05 ? "under 0.1 units" : `about ${units.toFixed(1)} units`);

/** Tools by the name a person knows them by. One not listed is its own short name. */
const TOOLS: Record<string, string> = {
  "sdcpp/minimax-h3": "MiniMax H3", "comfy/workflow": "a ComfyUI workflow", "comfy/finish": "ComfyUI finish",
  "ollama/qwen": "Qwen", "mlx/maya2": "Maya", "mlx/kokoro": "Kokoro", "mlx/flux2-klein": "FLUX", "mlx/ace-step-1.5": "ACE-Step",
  "browser/hyperframes": "the browser renderer", "ffmpeg/kenburns": "ffmpeg", "mock/video": "a stand-in clip", "mock/pass": "a stand-in pass", "comfy/pass": "a ComfyUI workflow", "mock/finish": "a stand-in finish", "series/place": "the series' own pictures", "series/speaker": "whoever talks, cut from their sheet", fixture: "a file you gave",
};
export const plainTool = (id: string): string => TOOLS[id] ?? id.split("/").at(-1) ?? id;

/** The chat's reason with its node and tool said as the cards say them. A path keeps its slashes. */
export const plainReason = (says: string): string => says
  .replace(/\bThe ([a-z][a-z0-9-]*) node\b/gu, (all, id: string) => {
    // `finish-2` is the second Finish card; a helper (`stt`) is said as the card it belongs to.
    const kind = /^(.+)-\d+$/u.exec(id)?.[1] ?? id;
    const step = STEPS.find((s) => s.id === kind || s.helpers?.includes(kind));
    return step === undefined ? all : `The ${kind === id ? step.name : plainNode(id)} step`;
  })
  .replace(/(?<![\w/.:-])[a-z]\w*\/[a-z0-9][\w.-]*\w(?![\w/])/gu, plainTool);

/** A setting a person would say, in their words. */
function plainSetting(key: string, v: unknown): string | undefined {
  if (key === "takes" && typeof v === "number") return `${v} take${v === 1 ? "" : "s"}`;
  if (key === "quality" && (v === "preview" || v === "final")) return v === "preview" ? "preview size" : "full size";
  if (key === "steps" && typeof v === "number") return `${v} steps`;
  if (key === "voice" && typeof v === "string") return `voice ${v}`;
  return undefined;
}

function plainOp(op: RecipeOp, about: OpAbout | undefined): string {
  switch (op.op) {
    case "set": {
      const said = plainSetting(op.key, op.value) ?? `${op.key} ${String(op.value)}`;
      const was = about?.was;
      // "1 take (was 2)": the noun is said already.
      const before = op.key === "takes" || typeof was === "object" ? was : plainSetting(op.key, was) ?? was;
      const old = before === undefined || typeof before === "object" ? "" : ` (was ${String(before)})`;
      const where = op.node ?? about?.node;
      return `${where === undefined ? plainTool(op.provider) : plainNode(where)}: ${said}${old}`;
    }
    case "tool": return `${plainNode(op.node)}: ${op.tools.filter((t) => t !== "none").map(plainTool).join(", then ") || "off"}`;
    case "off": case "on": return `${plainNode(op.node)} ${op.op}`;
    case "add-node": return op.name !== undefined ? `Added a step: ${op.name}` : `Added another ${plainNode(op.kind ?? op.like?.replace(/-\d+$/u, "") ?? "")} step`;
    case "remove-node": return `Removed ${plainNode(op.node)}`;
    case "rename": return `${plainNode(op.node)} is now called ${op.to}`;
    case "wire": return `${plainNode(op.from)} goes into ${plainNode(op.to)}`;
    case "unwire": return `${plainNode(op.from)} no longer goes into ${plainNode(op.to)}`;
  }
}

/** A recipe change as the cards say it: "Video: 1 take (was 2) · next film about 4.7 units a minute". */
export function plainOps(ops: ReadonlyArray<RecipeOp>, about: ReadonlyArray<OpAbout> | undefined, units: number | undefined): string[] {
  const cost = units === undefined ? "" : ` · next film ${spent(units)}${units === 0 ? "" : " a minute"}`;
  return ops.map((op, i) => plainOp(op, about?.[i]) + (i === ops.length - 1 ? cost : ""));
}

/** "Video: MiniMax H3 · 1 take · preview size". The settings a person would say; the rest are in the form below it. */
export function plainSummary(name: string, node: RecipeNode): string {
  if (node.pure) return `${name}: done by the studio itself`;
  if (!node.on || node.tools[0] === undefined) return `${name}: off`;
  const v = node.settings[0]?.values ?? {};
  const said = ["takes", "quality", "steps", "voice"].flatMap((k) => plainSetting(k, v[k]) ?? []);
  return [`${name}: ${plainTool(node.tools[0])}`, ...said].join(" · ");
}
