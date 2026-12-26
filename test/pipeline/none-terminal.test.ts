import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline } from "@pipeline/run.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * ADR 0014: `none` is a legal terminal — `[sdcpp/wan2.2-ti2v-5b-q4, none]` means "try the
 * model, otherwise ship without". A model that is missing, or fails a unit, must cost
 * that unit's clip and nothing else: the film still composes, the beat keeps its still.
 */
const dir = mkdtempSync(join(tmpdir(), "none-terminal-"));
// Never a real model in a test: both paths are missing, whatever this machine has installed.
const KEYS = ["AVS_SDCPP_BIN", "AVS_WAN_GGUF_DIR"] as const;
const before = KEYS.map((k) => process.env[k]);
beforeAll(() => { for (const k of KEYS) process.env[k] = join(dir, "no-model-here"); });
afterAll(() => {
  KEYS.forEach((k, i) => { if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]; });
  rmSync(dir, { recursive: true, force: true });
});

describe("a chain that ends in none", () => {
  test("units no provider made are dropped, not failures, and the film still renders", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = {
      ...mock, animate: "all" as const,
      route: { ...mock.route, video: ["sdcpp/wan2.2-ti2v-5b-q4", "none"] },
    };
    const notes: string[] = [];
    const result = await runPipeline({
      db: createDb(join(dir, "m.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_none", workDir: join(dir, "w"), artifactsDir: join(dir, "art"),
      seed: 0, topic: "t", targetMinutes: 1,
      onEvent: (e) => { if (e.kind === "stage:note" && e.stage === "video") notes.push(e.message); },
    });
    expect(result.failed).toEqual([]);
    expect(result.artifacts.get("render")?.length).toBe(1);
    expect(result.artifacts.get("video") ?? []).toEqual([]);
    expect(notes.some((n) => n.startsWith("shipping without"))).toBe(true);
  });

  test("a chain with no none still fails what it could not make", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = { ...mock, animate: "all" as const, route: { ...mock.route, video: ["sdcpp/wan2.2-ti2v-5b-q4"] } };
    const result = await runPipeline({
      db: createDb(join(dir, "n.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_strict", workDir: join(dir, "w2"), artifactsDir: join(dir, "art2"),
      seed: 0, topic: "t", targetMinutes: 1,
    });
    expect(result.failed.map((f) => f.stage)).toContain("video");
  });

  test("a clip the model made but that did not move is passed on, and the shot keeps its still (quality plan 2)", async () => {
    // A fake sd-cli that writes a clip in which nothing moves; fake weight files so the provider is available.
    const { path: ffmpeg } = await resolveFfmpeg();
    const weights = join(dir, "gguf");
    for (const f of ["Wan2.2-TI2V-5B-Q4_K_M.gguf", "taew2_2.safetensors", "umt5/umt5-xxl-encoder-Q4_K_M.gguf"]) {
      mkdirSync(join(weights, f, ".."), { recursive: true });
      writeFileSync(join(weights, f), "x");
    }
    const bin = join(dir, "sd-cli");
    writeFileSync(bin, `#!/bin/sh
while [ "$#" -gt 0 ]; do [ "$1" = "-o" ] && out="$2"; shift; done
mkdir -p "$(dirname "$out")"
exec ${ffmpeg} -hide_banner -loglevel error -y -f lavfi -i color=c=gray:size=64x36:rate=24 -frames:v 49 "$out"
`);
    chmodSync(bin, 0o755);
    const saved = [process.env["AVS_SDCPP_BIN"], process.env["AVS_WAN_GGUF_DIR"]] as const;
    [process.env["AVS_SDCPP_BIN"], process.env["AVS_WAN_GGUF_DIR"]] = [bin, weights];
    try {
      const mock = await loadProfile("profiles/mock.yaml");
      const profile = { ...mock, animate: "hero" as const, route: { ...mock.route, video: ["sdcpp/wan2.2-ti2v-5b-q4", "none"] } };
      const notes: string[] = [];
      const errors: unknown[] = [];
      const result = await runPipeline({
        db: createDb(join(dir, "s.db")), profile, format: await loadFormat("formats/demo.yaml"),
        projectId: "p", runId: "run_still", workDir: join(dir, "w3"), artifactsDir: join(dir, "art3"),
        seed: 0, topic: "t", targetMinutes: 1,
        onEvent: (e) => {
          if (e.kind === "stage:note" && e.stage === "video") notes.push(e.message);
          if (e.kind === "unit:error") errors.push(e);
        },
      });
      expect(result.failed).toEqual([]);
      expect(errors).toEqual([]);
      expect(result.artifacts.get("video") ?? []).toEqual([]);
      expect(result.artifacts.get("render")?.length).toBe(1);
      expect(notes.some((n) => n.includes("almost nothing moved") && n.includes("still + camera move"))).toBe(true);
    } finally {
      for (const [k, v] of [["AVS_SDCPP_BIN", saved[0]], ["AVS_WAN_GGUF_DIR", saved[1]]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, 60_000);
});
