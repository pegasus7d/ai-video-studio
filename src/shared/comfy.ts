import { existsSync, mkdirSync, rmdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { hashBytes } from "@core/hash.ts";
import type { Availability } from "@core/provider.ts";
import { runCommand } from "@core/sidecar.ts";
import { lastWords } from "@shared/time-l.ts";
import { fillSlots, formatOf } from "@shared/comfy-import.ts";
import { uiToApi, type ObjectInfo } from "@shared/comfy-ui-to-api.ts";

/**
 * ComfyUI (GPL-3.0) as an engine the studio calls over HTTP and never imports (ADR 0041).
 * The same workflow JSON runs on the Mac, where the server is started for the batch and stopped after
 * it because it holds the GPU's memory, or wherever AVS_COMFY_URL points (a Colab VM through ssh).
 */
type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
type Values = Readonly<Record<string, string | number>>;
type Given = Readonly<Record<string, string | number | boolean>>;
interface Host { readonly signal: AbortSignal; readonly report: (message: string) => void }
interface Job { readonly base: string; readonly graph: unknown; readonly files: Readonly<Record<string, string>>; readonly values: Given;
  readonly outDir: string; readonly signal: AbortSignal; readonly pollMs?: number }

const comfyDir = () => resolve(process.env["AVS_COMFY_DIR"] ?? "vendor/ComfyUI");
const remote = () => process.env["AVS_COMFY_URL"]?.replace(/\/+$/u, "");
const local = () => `http://127.0.0.1:${process.env["AVS_COMFY_PORT"] ?? "8188"}`;
const answers = (base: string) => fetch(`${base}/api/system_stats`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);

export async function comfyReady(): Promise<Availability> {
  const url = remote();
  if (url !== undefined) return (await answers(url)) ? { ok: true } : { ok: false, reason: `no ComfyUI answers at AVS_COMFY_URL ${url}` };
  const python = join(comfyDir(), ".venv/bin/python");
  return existsSync(python) ? { ok: true } : { ok: false, reason: `no ComfyUI at ${comfyDir()} — run scripts/comfy/install.sh, or set AVS_COMFY_URL` };
}

/** Puts `values` into the `{{name}}` slots of an API-format workflow. A slot that is a whole value keeps the value's type. */
export function fillWorkflow(graph: unknown, values: Values): Graph {
  const nodes = Object.values(graph as Graph);
  if (nodes.length === 0 || nodes.some((n) => typeof n?.class_type !== "string")) {
    throw new Error("not an API-format workflow: in ComfyUI use File > Export (API)");
  }
  const get = (name: string) => {
    const v = values[name];
    if (v === undefined) throw new Error(`the workflow wants {{${name}}}, which nobody gave`);
    return v;
  };
  return JSON.parse(JSON.stringify(graph), (_k, v: unknown) => {
    if (typeof v !== "string") return v;
    const whole = /^\{\{(\w+)\}\}$/u.exec(v)?.[1];
    return whole === undefined ? v.replace(/\{\{(\w+)\}\}/gu, (_m, n: string) => String(get(n))) : get(whole);
  }) as Graph;
}

/**
 * The graph to post. One written for the studio has `{{name}}` slots. One dropped in as it is (ADR 0045) has none:
 * its own titled nodes are the slots, and a saved (UI-format) file is first turned into the API format with this server's node list.
 */
async function readyWorkflow(base: string, graph: unknown, values: Given, signal: AbortSignal): Promise<Graph> {
  if (JSON.stringify(graph).includes("{{")) return fillWorkflow(graph, values as Values);
  if (formatOf(graph) === "api") return fillSlots(graph, values);
  const info = await fetch(`${base}/api/object_info`, { signal });
  if (!info.ok) throw new Error(`ComfyUI would not list its nodes: ${info.status}`);
  return fillSlots(uiToApi(graph, (await info.json()) as ObjectInfo), values);
}

/** One workflow: files up, graph posted, waited for, and what its save nodes wrote brought into `outDir`. */
export async function runWorkflow(job: Job): Promise<string[]> {
  const { base, signal } = job;
  const post = (path: string, body: unknown, s?: AbortSignal) => fetch(`${base}/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...(s === undefined ? {} : { signal: s }) });
  const sent: Record<string, string> = {};
  for (const [name, path] of Object.entries(job.files)) {
    const bytes = await Bun.file(path).bytes();
    const form = new FormData();
    form.set("image", new File([bytes], `${hashBytes(bytes).slice(0, 16)}-${basename(path)}`)); // the route takes any file, video too
    form.set("overwrite", "true");
    const r = await fetch(`${base}/api/upload/image`, { method: "POST", body: form, signal });
    if (!r.ok) throw new Error(`ComfyUI refused ${basename(path)}: ${r.status}`);
    sent[name] = ((await r.json()) as { name: string }).name;
  }
  const r = await post("/prompt", { prompt: await readyWorkflow(base, job.graph, { ...job.values, ...sent }, signal) }, signal);
  const reply = (await r.json()) as { prompt_id?: string; error?: { message: string }; node_errors?: Record<string, { errors: { message: string; details: string }[] }> };
  if (reply.prompt_id === undefined) {
    const why = Object.entries(reply.node_errors ?? {}).flatMap(([id, n]) => n.errors.map((e) => `${id}: ${e.message} (${e.details})`));
    throw new Error(`ComfyUI refused the workflow: ${why.join("; ") || (reply.error?.message ?? String(r.status))}`);
  }
  const done = await finished(job, reply.prompt_id).catch(async (err: unknown) => {
    if (signal.aborted) { // queued or running: only this job is taken off
      await post("/queue", { delete: [reply.prompt_id] }).catch(() => undefined);
      await post("/interrupt", { prompt_id: reply.prompt_id }).catch(() => undefined);
    }
    throw err;
  });
  const saved = Object.values(done.outputs).flatMap((o) => Object.values(o).flat()).filter((f): f is Saved => (f as Saved | null)?.type === "output");
  if (saved.length === 0) throw new Error("the workflow saved nothing");
  await mkdir(job.outDir, { recursive: true });
  return Promise.all(saved.map(async (f) => {
    const got = await fetch(`${base}/api/view?${new URLSearchParams({ ...f })}`, { signal });
    if (!got.ok) throw new Error(`ComfyUI would not hand over ${f.filename}: ${got.status}`);
    const path = join(job.outDir, basename(f.filename));
    await Bun.write(path, got);
    return path;
  }));
}

type Saved = { filename: string; subfolder: string; type: string };
interface History { status: { status_str: string; messages: [string, Record<string, unknown>][] }; outputs: Record<string, Record<string, unknown[]>> }

async function finished({ base, signal, pollMs = 1000 }: Job, id: string): Promise<History> {
  for (;;) {
    const h = ((await (await fetch(`${base}/api/history/${id}`, { signal })).json()) as Record<string, History>)[id];
    if (h?.status.status_str === "success") return h;
    if (h !== undefined) {
      const e = h.status.messages.find(([kind]) => kind === "execution_error")?.[1];
      throw new Error(e === undefined ? `ComfyUI stopped: ${h.status.status_str}` : `ComfyUI failed at ${String(e["node_id"])} (${String(e["node_type"])}): ${String(e["exception_message"]).trim()}`);
    }
    await sleep(pollMs, undefined, { signal });
  }
}

interface Comfy { readonly base: string; readonly run: (job: Omit<Job, "base">) => Promise<string[]>; readonly close: () => Promise<void> }

/** AVS_COMFY_URL's server, one already up on this machine, or one started under the heavy lock; `close` stops only that last kind. */
export async function openComfy(host: Host): Promise<Comfy> {
  const url = remote() ?? ((await answers(local())) ? local() : undefined);
  if (url !== undefined) return { base: url, run: (job) => runWorkflow({ base: url, ...job }), close: () => Promise.resolve() };
  const unlock = await heavyLock(host);
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, host.signal]);
  const base = local();
  const main = join(comfyDir(), "main.py");
  const server = runCommand(join(comfyDir(), ".venv/bin/python"), [main, "--listen", "127.0.0.1", "--port", new URL(base).port,
    "--offline", "--disable-auto-launch"], { signal });
  const died = server.then((r) => { throw new Error(`ComfyUI stopped: ${lastWords(r.stderr)}`); });
  died.catch(() => undefined); // it also ends when `close` stops it
  const close = async () => { stop.abort(); await server.catch(() => undefined); unlock(); };
  const up = async () => { while (!(await answers(base))) await sleep(250, undefined, { signal }); };
  try {
    host.report("starting ComfyUI");
    await Promise.race([up(), died]);
  } catch (err) {
    await close();
    throw err;
  }
  return { base, close,
    // A dying server breaks the connection a moment before it is seen to be gone; its own last words are the reason.
    run: (job) => runWorkflow({ base, ...job }).catch((err: unknown) => Promise.race([died, sleep(1000).then(() => { throw err; })])) };
}

/**
 * The machine's one heavy job at a time, across checkouts: the folder every builder's script makes with `mkdir`.
 * AVS_HEAVY_LOCK moves it; `held` says the caller already has it. Without the workspace there is nobody to share with.
 */
async function heavyLock({ signal, report }: Host): Promise<() => void> {
  const lock = process.env["AVS_HEAVY_LOCK"] ?? join(homedir(), "Lab/avs-wt/.heavy-lock");
  if (lock === "held" || !existsSync(dirname(lock))) return () => undefined;
  for (let said = false; ; said = true) {
    try { mkdirSync(lock); break; } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      if (!said) report(`waiting for ${lock} (another heavy job; AVS_HEAVY_LOCK=held if it is yours)`);
      await sleep(2000, undefined, { signal });
    }
  }
  const free = () => { try { rmdirSync(lock); } catch { /* already given back */ } };
  process.once("exit", free); // SIGTERM ends in process.exit (core/children.ts)
  return () => { process.off("exit", free); free(); };
}
