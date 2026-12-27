import { useEffect, useState } from "react";
import { FIELD, Setting } from "@/components/setting-field";
import { WorkflowSlots } from "@/components/workflow-slots";
import { plainTool } from "@/lib/plain-words";
import type { RecipeNode, GraphSettings, NodeTrace, RecipeOp } from "@/lib/recipe-types";
import type { StageView } from "@/lib/types";

/**
 * One node, opened (ADR 0045, decision 6): what it is set to, which can be changed here, and
 * what it made, with its status, time and units. No log: when a node fails the chat reads the
 * log itself and says what went wrong (`read_node_log`). Nothing is kept in this
 * component: a change is an op sent up, and the graph comes back from the server.
 */
interface Props {
  node: RecipeNode;
  /** The step's plain name, and its tool and settings in plain words. */
  title?: string | undefined;
  summary?: string | undefined;
  stage?: StageView | undefined;
  runId?: string | undefined;
  /** Why the last change was refused, in the server's words. */
  error?: string | undefined;
  onOps: (ops: RecipeOp[]) => void;
}

const BUTTON = "rounded-md border border-border px-2 py-1 text-xs hover:border-primary/50";
const seconds = (ms: number): string => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);
const fileUrl = (path: string): string => `/api/file?path=${encodeURIComponent(path)}`;

/** The settings a ComfyUI workflow is named by: its own slots are shown under it (ADR 0045, milestone 2). */
const WORKFLOW_KEYS = ["workflow", "look", "upscale"];

function Settings({ settings, node, onOps }: { settings: GraphSettings; node?: string | undefined; onOps: Props["onOps"] }) {
  // A setting that is itself a list or a set of values (a size, a workflow's slots) is not one field.
  const keys = Object.entries(settings.schema.properties ?? {}).filter(([, p]) => p.type !== "object" && p.type !== "array").map(([k]) => k);
  if (keys.length === 0) return <p className="text-xs text-muted-foreground">Nothing to set here.</p>;
  // An added node's settings are its own (ADR 0049): the change says which node.
  const set = (key: string, value: string | number | boolean): void => onOps([{ op: "set", provider: settings.provider, key, value, ...(node === undefined ? {} : { node }) }]);
  const label = (key: string): string => settings.plain?.[key]?.label ?? key;
  const file = WORKFLOW_KEYS.map((k) => [k, settings.values[k]] as const).find(([, v]) => typeof v === "string" && v.endsWith(".json"));
  return (
    <div className="flex flex-col gap-2.5">
      {keys.map((key) => (
        <Setting key={key} name={key} label={label(key)} help={settings.plain?.[key]?.help} schema={settings.schema.properties![key]!} value={settings.values[key]} onSet={(value) => set(key, value)} />
      ))}
      {file !== undefined && (
        <WorkflowSlots path={file[1] as string} values={(settings.values["slots"] ?? {}) as Record<string, unknown>}
                       onSet={(name, value) => set(`slots.${name}`, value)} onDropped={(path) => set(file[0], path)} />
      )}
      {/* The real names, for whoever writes a recipe by hand or reads a log (owner, 2026-12-27). */}
      <details className="text-[11px] text-muted-foreground">
        <summary className="cursor-pointer select-none">show details</summary>
        <p className="mono mt-1">{settings.provider}</p>
        {keys.map((key) => <p key={key} className="mono">{label(key)} = {key}</p>)}
      </details>
    </div>
  );
}

/** What the node made: words to read, pictures, clips and sound to play. Never a log (owner, 2026-12-27). */
function Outputs({ runId, node }: { runId: string; node: string }) {
  const [trace, setTrace] = useState<NodeTrace>();
  useEffect(() => {
    let live = true;
    void fetch(`/api/runs/${runId}/trace?stage=${node}`)
      .then((r) => r.json() as Promise<NodeTrace>)
      .then((t) => { if (live) setTrace(t); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [runId, node]);
  if (trace === undefined) return null;
  if (trace.units.length === 0) return <p className="text-xs text-muted-foreground">Nothing made by this node in this film yet.</p>;
  const s = trace.summary;
  return (
    <div className="flex flex-col gap-2 text-xs">
      {s !== undefined && (
        <p className="text-muted-foreground">
          {s.produced + s.reused} of {s.planned} units{s.reused > 0 && `, ${s.reused} reused`}{s.failed > 0 && `, ${s.failed} failed`} · {seconds(s.durationMs)} · {plainTool(s.providerId)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {trace.units.flatMap((u) => u.paths.map((p) => /\.(mp4|webm|mov)$/u.test(p)
          ? <video key={p} src={fileUrl(p)} title={u.unitId} controls className="max-h-40 rounded" />
          : /\.(png|jpe?g|webp)$/u.test(p)
            ? <img key={p} src={fileUrl(p)} alt={u.unitId} title={u.unitId} loading="lazy" className="h-24 rounded" />
            : /\.(wav|m4a|mp3|flac)$/u.test(p)
              ? <audio key={p} src={fileUrl(p)} title={u.unitId} controls className="h-8 w-full" />
              : []))}
      </div>
      {trace.units.flatMap((u) => u.words).map((w, i) => <p key={i} className="whitespace-pre-wrap leading-relaxed">{w}</p>)}
    </div>
  );
}

export function NodeInspector({ node, title: plain, summary, stage, runId, error, onOps }: Props) {
  const title = "mb-1.5 mt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground";
  return (
    <section aria-label={`${plain ?? node.id} step`} className="flex flex-col p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{summary ?? plain ?? node.id}</h2>
        {!node.pure && (
          <span className="flex shrink-0 gap-1">
            <button type="button" className={BUTTON} onClick={() => onOps([{ op: "add-node", like: node.id, after: node.id }])}>Duplicate</button>
            {node.added === true && <button type="button" className={BUTTON} onClick={() => onOps([{ op: "remove-node", node: node.id }])}>Remove</button>}
            <button type="button" className={BUTTON} onClick={() => onOps([{ op: node.on ? "off" : "on", node: node.id }])}>{node.on ? "Turn off" : "Turn on"}</button>
          </span>
        )}
      </div>
      {node.added === true && (
        <div className="mt-2">
          <Setting name="name" label="Name" schema={{ type: "string" }} value={plain ?? node.id} onSet={(to) => onOps([{ op: "rename", node: node.id, to: String(to) }])} />
        </div>
      )}
      {error !== undefined && <p role="alert" className="mt-2 rounded-md border border-destructive/40 px-2 py-1.5 text-xs">{error}</p>}

      {node.pure && <p className="mt-2 text-xs text-muted-foreground">The studio does this step itself: no tool to pick and nothing to set.</p>}
      {node.on && !node.pure && (
        <>
          <h3 className={title}>Tool</h3>
          <select aria-label="tool" className={FIELD} value={node.tools[0] ?? ""}
                  onChange={(e) => onOps([{ op: "tool", node: node.id, tools: [e.target.value] }])}>
            {node.offered.map((t) => <option key={t} value={t}>{plainTool(t)}</option>)}
          </select>
          {node.tools.length > 1 && <p className="mt-1 text-[11px] text-muted-foreground">then {node.tools.slice(1).map(plainTool).join(", then ")}</p>}
          <h3 className={title}>Settings</h3>
          <div className="flex flex-col gap-3">{node.settings.map((s) => <Settings key={s.provider} settings={s} node={node.added === true ? node.id : undefined} onOps={onOps} />)}</div>
        </>
      )}

      <h3 className={title}>Outputs</h3>
      {stage !== undefined && <p className="mb-1.5 text-xs text-muted-foreground">{stage.status}{stage.status === "running" && <> · <span>{stage.completed}/{stage.units}</span></>}</p>}
      {runId === undefined
        ? <p className="text-xs text-muted-foreground">No film has run in this chat yet.</p>
        : <Outputs key={stage?.status} runId={runId} node={node.id} />}
    </section>
  );
}
