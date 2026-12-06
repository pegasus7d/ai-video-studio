import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The entity registry, enforced.
 *
 * `docs/SCHEMAS.md` exists so two people cannot both invent `Shot`. Rule 2 says
 * claim the name before you write it, nothing enforced that, and it rotted exactly
 * as predicted — fourteen shapes landed in one session unclaimed, `ShotFacts`
 * among them, which four modules now import.
 *
 * This is a CHECK, not a generator, and the difference is the point. The registry
 * records who owns a shape and what it derives from; a scanner cannot know either.
 * So the scan finds every exported shape and fails on one the doc has never heard
 * of, and a person still writes the row.
 */
const ROOTS = ["src", "ui/src"];
const DOC = "docs/SCHEMAS.md";

const EXPORTED = [
  /^export (?:interface|type) (\w+)/gm,
  /^export const (\w+) = sqliteTable/gm,
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    // Tests are not entities anyone imports, and generated barrels restate what
    // their sources already claim.
    if (name === "node_modules" || name === "__tests__") return [];
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Every exported shape, mapped to the file that owns it. */
export function exportedShapes(): Map<string, string> {
  const found = new Map<string, string>();
  for (const root of ROOTS) {
    for (const file of sourceFiles(root)) {
      const text = readFileSync(file, "utf8");
      for (const pattern of EXPORTED) {
        for (const m of text.matchAll(pattern)) {
          if (!found.has(m[1] as string)) found.set(m[1] as string, file);
        }
      }
    }
  }
  return found;
}

/**
 * Every name the registry claims.
 *
 * Taken from the backticked cells, with generics and slashes stripped: the doc
 * writes `StageIn<K>` and `editNodes` / `EditNodeRow`, and both of those claim
 * names a scan sees bare.
 */
export function claimedNames(doc = readFileSync(DOC, "utf8")): Set<string> {
  const names = new Set<string>();
  for (const m of doc.matchAll(/`([^`]+)`/g)) {
    for (const part of (m[1] as string).split("/")) {
      const name = part.trim().replace(/<.*$/u, "").replace(/^~~|~~$/gu, "").trim();
      if (/^\w+$/u.test(name)) names.add(name);
    }
  }
  return names;
}

/** Those the registry has never heard of, as "Name (file)". */
export function unclaimed(shapes = exportedShapes()): string[] {
  const claimed = claimedNames();
  return [...shapes]
    .filter(([name]) => !claimed.has(name))
    .map(([name, file]) => `${name} (${file})`)
    .sort();
}
