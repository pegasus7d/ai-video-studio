import { useEffect, useState } from "react";
import type { RecipeNode, GraphSettings, NodeTrace, RecipeOp, SettingSchema } from "@/lib/recipe-types";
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

const FIELD = "h-7 w-full rounded-md border border-border bg-card px-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary";
const seconds = (ms: number): string => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);
const fileUrl = (path: string): string => `/api/file?path=${encodeURIComponent(path)}`;

function Setting({ name, schema, value, onSet }: { name: string; schema: SettingSchema; value: unknown; onSet: (v: string | number | boolean) => void }) {
  const id = `setting-${name}`;
  const numeric = schema.type === "integer" || schema.type === "number";
  const [draft, setDraft] = useState(String(value ?? ""));
  useEffect(() => setDraft(String(value ?? "")), [value]);
  const commit = (): void => { if (draft !== String(value ?? "")) onSet(numeric ? Number(draft) : draft); };
  return (
    <label htmlFor={id} className="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs">
      <span className="mono truncate text-muted-foreground">{name}</span>
      {schema.enum !== undefined ? (
        <select id={id} aria-label={name} className={FIELD} value={String(value ?? "")}
                onChange={(e) => onSet(numeric ? Number(e.target.value) : e.target.value)}>
          {schema.enum.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
        </select>
      ) : schema.type === "boolean" ? (
        <input id={id} aria-label={name} type="checkbox" checked={value === true} onChange={(e) => onSet(e.target.checked)} />
      ) : (
        <input id={id} aria-label={name} className={FIELD} type={numeric ? "number" : "text"} value={draft}
               min={schema.minimum} max={schema.maximum}
               onChange={(e) => setDraft(e.target.value)} onBlur={commit}
               onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      )}
    </label>
  );
}

function Settings({ settings, onOps }: { settings: GraphSettings; onOps: Props["onOps"] }) {
  const keys = Object.keys(settings.schema.properties ?? {});
  if (keys.length === 0) return <p className="text-xs text-muted-foreground">{settings.provider} has no settings.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="mono text-[11px] text-muted-foreground">{settings.provider}</p>
      {keys.map((key) => (
        <Setting key={key} name={key} schema={settings.schema.properties![key]!} value={settings.values[key]}
                 onSet={(value) => onOps([{ op: "set", provider: settings.provider, key, value }])} />
      ))}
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
          {s.produced + s.reused} of {s.planned} units{s.reused > 0 && `, ${s.reused} reused`}{s.failed > 0 && `, ${s.failed} failed`} · {seconds(s.durationMs)} · {s.providerId}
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
          <button type="button" onClick={() => onOps([{ op: node.on ? "off" : "on", node: node.id }])}
                  className="rounded-md border border-border px-2 py-1 text-xs hover:border-primary/50">
            {node.on ? "Turn off" : "Turn on"}
          </button>
        )}
      </div>
      {error !== undefined && <p role="alert" className="mt-2 rounded-md border border-destructive/40 px-2 py-1.5 text-xs">{error}</p>}

      {node.pure && <p className="mt-2 text-xs text-muted-foreground">The studio's own code: no tool to pick and nothing to set.</p>}
      {node.on && !node.pure && (
        <>
          <h3 className={title}>Tool</h3>
          <select aria-label="tool" className={FIELD} value={node.tools[0] ?? ""}
                  onChange={(e) => onOps([{ op: "tool", node: node.id, tools: [e.target.value] }])}>
            {node.offered.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {node.tools.length > 1 && <p className="mt-1 text-[11px] text-muted-foreground">then {node.tools.slice(1).join(", then ")}</p>}
          <h3 className={title}>Settings</h3>
          <div className="flex flex-col gap-3">{node.settings.map((s) => <Settings key={s.provider} settings={s} onOps={onOps} />)}</div>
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
