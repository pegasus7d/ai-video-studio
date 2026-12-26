import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { comfyReady, fillWorkflow, openComfy, runWorkflow } from "@shared/comfy.ts";

/** ComfyUI as an engine the studio calls (ADR 0041), against a fake server that speaks its HTTP API. */
const dir = mkdtempSync(join(tmpdir(), "avs-comfy-"));
const image = join(dir, "still.png");
writeFileSync(image, "PIXELS");
let mode: "ok" | "invalid" | "fails" | "slow" | "empty" = "ok";
let posted: Record<string, { inputs: Record<string, unknown> }> = {};
let interrupted: unknown[] = [];
const uploads: string[] = [];
const server = Bun.serve({ port: 0, async fetch(req) {
  const { pathname: full, searchParams } = new URL(req.url);
  if (!full.startsWith("/api/")) return new Response("ComfyUI is dropping its routes without /api", { status: 404 });
  const pathname = full.slice(4);
  if (pathname === "/system_stats") return Response.json({ system: {} });
  if (pathname === "/upload/image") {
    const f = (await req.formData()).get("image") as File;
    uploads.push(`${f.name}:${await f.text()}`);
    return Response.json({ name: f.name, subfolder: "", type: "input" });
  }
  if (pathname === "/prompt") {
    posted = ((await req.json()) as { prompt: typeof posted }).prompt;
    return mode === "invalid"
      ? Response.json({ error: { message: "Prompt outputs failed validation" }, node_errors: { model: { errors: [{ message: "Value not in list", details: "unet_name: 'x' not in []" }] } } }, { status: 400 })
      : Response.json({ prompt_id: "p1" });
  }
  if (pathname === "/queue" || pathname === "/interrupt") { interrupted.push(pathname, await req.json()); return new Response(); }
  if (pathname === "/history/p1") {
    if (mode === "slow") return Response.json({});
    if (mode === "fails") return Response.json({ p1: { status: { status_str: "error", messages: [["execution_error", { node_id: "sample", node_type: "KSampler", exception_message: "MPS out of memory" }]] }, outputs: {} } });
    const files = [{ filename: "v_1.mp4", subfolder: "avs", type: "output" }, { filename: "p.png", subfolder: "", type: "temp" }];
    return Response.json({ p1: { status: { status_str: "success", messages: [] }, outputs: mode === "empty" ? {} : { save: { images: files, animated: [true] } } } });
  }
  if (pathname === "/view") return new Response(`bytes of ${searchParams.get("subfolder")}/${searchParams.get("filename")}`);
  return new Response("no", { status: 404 });
} });
const base = `http://127.0.0.1:${server.port}`;

const NAMES = ["AVS_COMFY_URL", "AVS_COMFY_DIR", "AVS_HEAVY_LOCK", "AVS_COMFY_PORT"] as const;
const saved = NAMES.map((n) => [n, process.env[n]] as const);
beforeEach(() => { mode = "ok"; interrupted = []; process.env["AVS_HEAVY_LOCK"] = join(dir, "lock"); });
afterEach(() => { for (const [k, v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
afterAll(async () => { await server.stop(true); rmSync(dir, { recursive: true, force: true }); });
const signal = () => new AbortController().signal;

describe("fillWorkflow", () => {
  const graph = { a: { class_type: "X", inputs: { width: "{{width}}", text: "a film: {{prompt}}", model: ["b", 0] } } };
  test("a slot that is the whole value keeps the value's type; links are left alone", () => {
    expect(fillWorkflow(graph, { width: 480, prompt: "say \"hi\" $&" })).toEqual({ a: { class_type: "X", inputs: { width: 480, text: "a film: say \"hi\" $&", model: ["b", 0] } } });
  });
  test("a slot nobody filled is an error that names it, not a prompt with braces in it", () => {
    expect(() => fillWorkflow(graph, { width: 480 })).toThrow("{{prompt}}");
  });
  test("the browser's save format is refused in words: only the API format can be posted", () => {
    expect(() => fillWorkflow({ nodes: [], links: [] }, {})).toThrow("Export (API)");
  });
});

describe("runWorkflow", () => {
  const graph = { load: { class_type: "LoadImage", inputs: { image: "{{image}}" } }, sample: { class_type: "KSampler", inputs: { seed: "{{seed}}" } } };
  const go = (s = signal()) => runWorkflow({ base, graph, files: { image }, values: { seed: 7 }, outDir: join(dir, "out"), signal: s, pollMs: 5 });

  test("sends the files, posts the filled graph, and brings back what was saved, not the previews", async () => {
    const paths = await go();
    expect(paths).toHaveLength(1);
    expect(readFileSync(paths[0]!, "utf8")).toBe("bytes of avs/v_1.mp4");
    expect(uploads.at(-1)).toEndWith(":PIXELS");
    expect(uploads.at(-1)).toStartWith(String(posted["load"]!.inputs["image"]));
    expect(posted["sample"]!.inputs["seed"]).toBe(7);
  });
  test("a graph ComfyUI refuses says which node and why", async () => {
    mode = "invalid";
    expect(go()).rejects.toThrow("model: Value not in list (unet_name: 'x' not in [])");
  });
  test("a node that fails is named with its reason", async () => {
    mode = "fails";
    expect(go()).rejects.toThrow("sample (KSampler): MPS out of memory");
  });
  test("a run that saved nothing is an error", async () => {
    mode = "empty";
    expect(go()).rejects.toThrow("saved nothing");
  });
  test("aborting takes this job off the server, whether it waits or runs", async () => {
    mode = "slow";
    const c = new AbortController();
    setTimeout(() => c.abort(), 30);
    let failed = false;
    await go(c.signal).catch(() => { failed = true; });
    expect(failed).toBe(true);
    expect(interrupted).toEqual(["/queue", { delete: ["p1"] }, "/interrupt", { prompt_id: "p1" }]);
  });
});

describe("openComfy", () => {
  const withComfy = async <T>(host: Parameters<typeof openComfy>[0], work: (base: string) => Promise<T>): Promise<T> => {
    const comfy = await openComfy(host);
    try { return await work(comfy.base); } finally { await comfy.close(); }
  };
  /** An install whose `python` is a server that answers /system_stats, or exits at once. */
  const install = (name: string, body: string) => {
    const d = join(dir, name);
    mkdirSync(join(d, ".venv/bin"), { recursive: true });
    writeFileSync(join(d, "main.py"), "");
    writeFileSync(join(d, ".venv/bin/python"), `#!/bin/sh\n${body}\n`);
    chmodSync(join(d, ".venv/bin/python"), 0o755);
    process.env["AVS_COMFY_DIR"] = d;
    return d;
  };
  const free = () => { const s = Bun.serve({ port: 0, fetch: () => new Response() }); const p = s.port; void s.stop(true); return String(p); };

  test("a server elsewhere is used as it is: nothing is started and no lock is taken", async () => {
    process.env["AVS_COMFY_URL"] = `${base}/`;
    const seen = await withComfy({ signal: signal(), report: () => {} }, async (b) => [b, existsSync(join(dir, "lock"))]);
    expect(seen).toEqual([base, false]);
    expect(await comfyReady()).toEqual({ ok: true });
  });
  test("the local one starts under the heavy lock, and both are gone afterwards, also when the work fails", async () => {
    delete process.env["AVS_COMFY_URL"];
    process.env["AVS_COMFY_PORT"] = free();
    const d = install("good", `exec "${process.execPath}" -e 'Bun.serve({ port: Number(process.argv[process.argv.indexOf("--port") + 1]), fetch: () => Response.json({}) })' -- "$@"`);
    const url = `http://127.0.0.1:${process.env["AVS_COMFY_PORT"]}`;
    expect(await comfyReady()).toEqual({ ok: true });
    const work = withComfy({ signal: signal(), report: () => {} }, async (b) => {
      expect(b).toBe(url);
      expect((await fetch(b)).ok).toBe(true);
      expect(existsSync(join(dir, "lock"))).toBe(true);
      throw new Error("the work failed");
    });
    expect(work).rejects.toThrow("the work failed");
    await work.catch(() => {});
    expect(existsSync(join(dir, "lock"))).toBe(false);
    expect(await fetch(url).then(() => "up", () => "down")).toBe("down");
    expect(d).toBeTruthy();
  });
  test("a server that dies during a job says why, not only that the connection broke", async () => {
    delete process.env["AVS_COMFY_URL"];
    process.env["AVS_COMFY_PORT"] = free();
    install("crashes", `exec "${process.execPath}" -e 'Bun.serve({ port: Number(process.argv[process.argv.indexOf("--port") + 1]), fetch: (r) => { if (r.url.endsWith("/prompt")) { console.error("MPS backend out of memory"); process.exit(1); } return Response.json({}); } })' -- "$@"`);
    const comfy = await openComfy({ signal: signal(), report: () => {} });
    const job = comfy.run({ graph: { a: { class_type: "X", inputs: {} } }, files: {}, values: {}, outDir: dir, signal: signal() });
    const why = await job.catch(String);
    await comfy.close();
    expect(why).toContain("MPS backend out of memory");
    expect(existsSync(join(dir, "lock"))).toBe(false);
  });
  test("waits for a lock someone else holds, says so, and leaves it alone when aborted", async () => {
    delete process.env["AVS_COMFY_URL"];
    process.env["AVS_COMFY_PORT"] = free();
    install("waits", "exit 0");
    mkdirSync(join(dir, "lock"));
    const said: string[] = [];
    const c = new AbortController();
    setTimeout(() => c.abort(), 30);
    let failed = false;
    await withComfy({ signal: c.signal, report: (m) => said.push(m) }, async () => {}).catch(() => { failed = true; });
    expect(failed).toBe(true);
    expect(said.join()).toContain("waiting for");
    expect(existsSync(join(dir, "lock"))).toBe(true);
    rmSync(join(dir, "lock"), { recursive: true });
  });
  test("a server that dies on start is an error with its last words, and the lock is given back", async () => {
    delete process.env["AVS_COMFY_URL"];
    process.env["AVS_COMFY_PORT"] = free();
    install("dies", "echo 'No module named torch' >&2; exit 1");
    expect(withComfy({ signal: signal(), report: () => {} }, async () => {})).rejects.toThrow("No module named torch");
    await Bun.sleep(50);
    expect(existsSync(join(dir, "lock"))).toBe(false);
  });
  test("with nothing installed it says what to run", async () => {
    delete process.env["AVS_COMFY_URL"];
    process.env["AVS_COMFY_DIR"] = join(dir, "nowhere");
    const r = await comfyReady();
    expect(r.ok === false ? r.reason : "").toContain("scripts/comfy/install.sh");
  });
});
