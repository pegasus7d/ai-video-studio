import { routeFor } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { allStages, providersFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";
import { isUp, resident } from "@shared/ollama.ts";
import type { Finding } from "@cli/finding.ts";

/**
 * ADR 0006 names `doctor` as the thing that verifies OLLAMA_MAX_LOADED_MODELS=1. Ollama
 * is a daemon with its own residency policy: if it keeps two models loaded, the
 * Governor's accounting is fiction, because it cannot see them.
 */
export async function checkOllama(profile: Profile): Promise<Finding[]> {
  const usesOllama = allStages().some((stage) => {
    const id = routeFor(profile, stage.kind);
    return id !== undefined && providersFor(stage.kind as StageKind)
      .some((p) => p.meta.id === id && p.meta.backend === "ollama");
  });
  if (!usesOllama) return [];

  if (!(await isUp())) {
    return [{
      name: "ollama", level: "fail", detail: "daemon not responding",
      fix: "ollama serve",
    }];
  }

  const out: Finding[] = [
    { name: "ollama", level: "ok", detail: `up; resident: ${(await resident()).map((m) => m.name).join(", ") || "none"}` },
  ];

  const limit = process.env["OLLAMA_MAX_LOADED_MODELS"];
  out.push(limit === "1"
    ? { name: "ollama max loaded", level: "ok", detail: "1" }
    : {
        name: "ollama max loaded", level: "warn",
        detail: `${limit ?? "unset"} — Ollama may hold several models the Governor cannot see (ADR 0006)`,
        fix: "export OLLAMA_MAX_LOADED_MODELS=1",
      });
  return out;
}
