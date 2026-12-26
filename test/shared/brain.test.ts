import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { BRAIN_MODEL, sameModel } from "@shared/brain.ts";
import { chat, KEEP_ALIVE } from "@shared/ollama.ts";

/**
 * The owner's rule: the brain answers from Colab while Colab has it, and from the Mac the moment it
 * does not — session down, tunnel dead or the T4 gone to a repaint — with nothing to switch.
 */
interface Fake { url: string; asked: Array<Record<string, unknown>>; probes: number; loaded: boolean; mode: "ok" | "hang" | "break"; stop: () => void }
function ollama(name: string): Fake {
  const f: Fake = { url: "", asked: [], probes: 0, loaded: true, mode: "ok", stop: () => undefined };
  const server = Bun.serve({ port: 0, idleTimeout: 30, async fetch(req) {
    if (f.mode === "hang") await Bun.sleep(8000);
    if (new URL(req.url).pathname === "/api/ps") { f.probes++; return Response.json({ models: f.loaded ? [{ name: `${BRAIN_MODEL}:latest`, size: 1 }] : [] }); }
    f.asked.push(await req.json() as Record<string, unknown>);
    return f.mode === "break" ? new Response("CUDA out of memory", { status: 500 }) : Response.json({ message: { content: name } });
  } });
  f.url = `http://127.0.0.1:${server.port}`;
  f.stop = () => void server.stop(true);
  return f;
}
const saved = { host: process.env["OLLAMA_HOST"], brain: process.env["AVS_BRAIN_URL"] };
const put = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
let colab: Fake;
let mac: Fake;
const ask = (model = BRAIN_MODEL, signal?: AbortSignal) => chat({ model, prompt: "p", ...(signal === undefined ? {} : { signal }) });

beforeEach(() => {
  colab = ollama("colab");
  mac = ollama("mac");
  put("OLLAMA_HOST", mac.url);
  put("AVS_BRAIN_URL", colab.url);
});
afterEach(() => { colab.stop(); mac.stop(); put("OLLAMA_HOST", saved.host); put("AVS_BRAIN_URL", saved.brain); });

describe("where the brain answers", () => {
  test("from Colab while it is up, and it stays loaded there", async () => {
    expect(await ask()).toBe("colab");
    expect(colab.asked[0]?.["keep_alive"]).toBe(-1);
    expect(mac.asked).toHaveLength(0);
  });

  test("a listed name is the model with or without :latest, and no other tag", () => {
    expect(["m", "m:latest", "m:q8", "m2:latest"].map((listed) => sameModel(listed, "m"))).toEqual([true, true, false, false]);
  });

  test("from the Mac when nothing listens: no session, or a dead tunnel", async () => {
    colab.stop();
    expect(await ask()).toBe("mac");
    expect(mac.asked[0]?.["keep_alive"]).toBe(KEEP_ALIVE);
  });

  test("from the Mac when Colab answers but a repaint has the T4", async () => {
    colab.loaded = false;
    expect(await ask()).toBe("mac");
  });

  test("from the Mac, soon, when the tunnel hangs", async () => {
    colab.mode = "hang";
    const t0 = performance.now();
    expect(await ask()).toBe("mac");
    expect(performance.now() - t0).toBeLessThan(4000);
  });

  test("from the Mac when Colab breaks in the middle, and the next call does not try it again", async () => {
    colab.mode = "break";
    expect(await ask()).toBe("mac");
    expect(await ask()).toBe("mac");
    expect(colab.asked).toHaveLength(1);
  });

  test("it is told not to think, wherever it answers; other models are asked as before", async () => {
    await ask();
    colab.stop();
    await ask();
    await ask("qwen2.5:7b-instruct");
    expect(colab.asked[0]?.["think"]).toBe(false);
    expect(mac.asked.map((a) => a["think"])).toEqual([false, undefined]);
  });

  test("the health check is not repeated for calls close together", async () => {
    await ask();
    await ask();
    expect(colab.probes).toBe(1);
  });

  test("a call the caller stopped is not asked again on the Mac", async () => {
    await expect(ask(BRAIN_MODEL, AbortSignal.abort())).rejects.toThrow();
    expect(mac.asked).toHaveLength(0);
  });

  test("other models never leave the Mac, and an empty setting keeps the brain there too", async () => {
    expect(await ask("qwen2.5:7b-instruct")).toBe("mac");
    put("AVS_BRAIN_URL", "");
    expect(await ask()).toBe("mac");
    expect(colab.probes).toBe(0);
  });
});
