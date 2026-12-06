import { access, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { providersFor } from "@core/registry.ts";
import { paramsFor, routeFor } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import type { StageKind } from "@core/stage-kinds.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { allStages } from "@core/registry.ts";

/**
 * Three levels, not two. An interrupted fetch leaves orphaned `.incomplete` blobs beside
 * a model that loads perfectly well — Kokoro is in exactly that state — so treating
 * partials as a hard failure is as misleading as ignoring them.
 */
export type Level = "ok" | "warn" | "fail";

export interface Finding {
  readonly name: string;
  readonly level: Level;
  readonly detail: string;
  /** What the user should run. Absent when nothing needs doing. */
  readonly fix?: string;
}

const PYTHON = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const HF = process.env["AVS_HF"] ?? resolve("sidecars/.venv/bin/hf");

export async function diagnose(profile: Profile): Promise<Finding[]> {
  return [
    await checkFfmpeg(),
    await checkPython(),
    ...(await checkWeights(profile)),
  ];
}

async function checkFfmpeg(): Promise<Finding> {
  try {
    const bin = await resolveFfmpeg();
    return bin.hasLibass
      ? { name: "ffmpeg", level: "ok", detail: `${bin.version} (libass)` }
      : {
          name: "ffmpeg", level: "fail",
          detail: `${bin.path} has no libass, so captions cannot be burned`,
          fix: "brew install ffmpeg-full",
        };
  } catch (err) {
    return { name: "ffmpeg", level: "fail", detail: String(err), fix: "brew install ffmpeg-full" };
  }
}

async function checkPython(): Promise<Finding> {
  try {
    await access(PYTHON);
  } catch {
    return {
      name: "sidecar venv", level: "fail", detail: `missing at ${PYTHON}`,
      fix: "uv venv sidecars/.venv --python 3.12 && bun run sidecar:install",
    };
  }
  const res = await runCommand(PYTHON, ["-I", "-c", "import mlx, mlx_audio, mlx_whisper, mflux"], {
    timeoutMs: 60_000,
  });
  return res.code === 0
    ? { name: "sidecar venv", level: "ok", detail: "mlx, mlx_audio, mlx_whisper, mflux import" }
    : {
        name: "sidecar venv", level: "fail",
        detail: res.stderr.trim().split("\n").at(-1) ?? "import failed",
        fix: "bun run sidecar:install",
      };
}

/** Weights the profile's routed providers declare, and whether they are already cached. */
export function requiredWeights(profile: Profile): string[] {
  const repos = new Set<string>();
  for (const stage of allStages()) {
    const id = routeFor(profile, stage.kind);
    if (id === undefined || id === "none") continue;
    const provider = providersFor(stage.kind as StageKind).find((p) => p.meta.id === id);
    if (provider?.weights === undefined) continue;
    const params = provider.params.parse(paramsFor(profile, id));
    for (const repo of provider.weights(params)) repos.add(repo);
  }
  return [...repos].sort();
}

async function checkWeights(profile: Profile): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const repo of requiredWeights(profile)) {
    const { level, detail } = await isCached(repo);
    out.push({
      name: `weights ${repo}`, level, detail,
      ...(level === "ok" ? {} : { fix: "avs doctor --fetch" }),
    });
  }
  return out;
}

function repoRoot(repo: string): string {
  const root = process.env["HF_HOME"] ?? join(homedir(), ".cache", "huggingface");
  return join(root, "hub", `models--${repo.replace(/\//gu, "--")}`);
}

/**
 * A present snapshot directory is NOT proof of a complete download — an interrupted
 * fetch leaves the directory in place with `.incomplete` blobs beside it. Reporting that
 * as cached is worse than reporting nothing, because the failure then surfaces as a
 * confusing load error minutes into a run.
 */
async function isCached(repo: string): Promise<{ level: Level; detail: string }> {
  const root = repoRoot(repo);
  try {
    if (!(await stat(join(root, "snapshots"))).isDirectory()) {
      return { level: "fail", detail: "not downloaded" };
    }
  } catch {
    return { level: "fail", detail: "not downloaded" };
  }

  const weightBytes = await weightSize(root);
  if (weightBytes < 1_000_000) {
    return { level: "fail", detail: "snapshot holds no weight file" };
  }

  let partial = 0;
  try {
    for (const blob of await readdir(join(root, "blobs"))) {
      if (blob.endsWith(".incomplete")) partial++;
    }
  } catch {
    /* no blobs dir: weights came from somewhere else, and they are present */
  }

  const size = `${Math.round(weightBytes / 1_048_576)} MB of weights`;
  return partial === 0
    ? { level: "ok", detail: size }
    : { level: "warn", detail: `${size}; ${partial} orphaned partial(s) from an interrupted fetch` };
}

/** Follows symlinks: the snapshot is links into blobs, so an unfollowed walk reads ~0. */
async function weightSize(root: string): Promise<number> {
  const res = await runCommand("find", [join(root, "snapshots"), "-name", "*.safetensors",
    "-o", "-name", "*.npz", "-o", "-name", "*.bin", "-o", "-name", "*.gguf"], { timeoutMs: 15_000 });
  let total = 0;
  for (const file of res.stdout.split("\n")) {
    if (file.trim() === "") continue;
    try {
      total += (await stat(file)).size;
    } catch { /* dangling link: counts as nothing, which is the point */ }
  }
  return total;
}

/**
 * Pre-pull weights through the `hf` CLI rather than letting a provider download mid-run.
 * A first render should not silently be a download, and the in-process downloader has
 * stalled on this machine where the CLI does not.
 */
export async function fetchWeights(
  profile: Profile,
  log: (line: string) => void,
): Promise<boolean> {
  let allOk = true;
  for (const repo of requiredWeights(profile)) {
    if ((await isCached(repo)).level === "ok") {
      log(`  cached   ${repo}`);
      continue;
    }
    log(`  fetching ${repo} ...`);
    const res = await runCommand(HF, ["download", repo], {
      env: { HF_HUB_ENABLE_HF_TRANSFER: "1" },
    });
    if (res.code === 0) {
      log(`  ok       ${repo}`);
    } else {
      allOk = false;
      log(`  FAILED   ${repo}: ${res.stderr.trim().split("\n").at(-1) ?? "unknown error"}`);
    }
  }
  return allOk;
}
