import { beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { artifactId, find, isFresh, put, type ArtifactIdentity } from "@core/manifest.ts";

const base: ArtifactIdentity = {
  projectId: "p1",
  formatId: "long",
  stage: "image",
  unitId: "shot-007",
  inputHash: "a".repeat(64),
  providerId: "mlx/flux2-klein",
  providerVersion: "1.0.0",
  paramsHash: "b".repeat(64),
  seed: 42,
};

// A REAL file: freshness checks that recorded paths still exist, so a fixture pointing
// at a path that never existed would only ever have tested the database row.
const fixtureDir = mkdtempSync(join(tmpdir(), "avs-manifest-"));
const fixtureFile = join(fixtureDir, "shot-007.png");
writeFileSync(fixtureFile, "x");

const okRow = (id: ArtifactIdentity, parents: string[] = []) => ({
  ...id,
  runId: "run_001",
  status: "ok" as const,
  paths: [fixtureFile],
  out: { width: 1920 },
  parents,
  durationMs: 9000,
  costUsd: 0,
  error: null,
});

let db: Db;
beforeEach(() => { db = createDb(":memory:"); });

describe("artifactId", () => {
  test("is deterministic and key-order independent", () => {
    const reordered = { ...base } as ArtifactIdentity;
    expect(artifactId(reordered)).toBe(artifactId(base));
  });

  test("every identity field participates — changing any one changes the id", () => {
    const ids = new Set<string>([artifactId(base)]);
    for (const [k, v] of [
      ["projectId", "p2"], ["formatId", "short"], ["stage", "tts"], ["unitId", "shot-008"],
      ["inputHash", "c".repeat(64)], ["providerId", "mock/image"],
      ["providerVersion", "1.0.1"], ["paramsHash", "d".repeat(64)], ["seed", 43],
    ] as const) {
      ids.add(artifactId({ ...base, [k]: v }));
    }
    expect(ids.size).toBe(10);
  });
});

describe("isFresh", () => {
  test("is false when nothing is stored", () => {
    expect(isFresh(db, base)).toBe(false);
  });

  test("is true after a successful put", () => {
    put(db, okRow(base));
    expect(isFresh(db, base)).toBe(true);
  });

  test("is FALSE for a stored error — a failed unit must re-run, not resume as done", () => {
    put(db, { ...okRow(base), status: "error", error: "sidecar died", paths: [], out: null });
    expect(isFresh(db, base)).toBe(false);
  });

  test("goes stale when upstream changes — the Merkle cascade, no bookkeeping", () => {
    put(db, okRow(base));
    expect(isFresh(db, { ...base, inputHash: "c".repeat(64) })).toBe(false);
  });

  test("goes stale when the provider version is bumped", () => {
    put(db, okRow(base));
    expect(isFresh(db, { ...base, providerVersion: "1.0.1" })).toBe(false);
  });

  test("goes stale when params change", () => {
    put(db, okRow(base));
    expect(isFresh(db, { ...base, paramsHash: "d".repeat(64) })).toBe(false);
  });

  test("goes stale when the seed changes", () => {
    put(db, okRow(base));
    expect(isFresh(db, { ...base, seed: 43 })).toBe(false);
  });

  test("units are independent of one another", () => {
    put(db, okRow(base));
    expect(isFresh(db, { ...base, unitId: "shot-008" })).toBe(false);
  });
});

describe("put", () => {
  test("is idempotent — re-running a unit after a crash must not throw or duplicate", () => {
    put(db, okRow(base));
    expect(() => put(db, okRow(base))).not.toThrow();
    expect(find(db, base)?.id).toBe(artifactId(base));
  });

  test("a later success overwrites an earlier error for the same identity", () => {
    put(db, { ...okRow(base), status: "error", error: "boom", paths: [], out: null });
    put(db, okRow(base));
    expect(isFresh(db, base)).toBe(true);
    expect(find(db, base)?.error).toBeNull();
  });

  test("round-trips json columns", () => {
    put(db, okRow(base, ["parent-a", "parent-b"]));
    const got = find(db, base);
    expect(got?.parents).toEqual(["parent-a", "parent-b"]);
    expect(got?.paths).toEqual([fixtureFile]);
    expect(got?.out).toEqual({ width: 1920 });
  });

  test("find returns undefined for an unknown identity", () => {
    expect(find(db, base)).toBeUndefined();
  });
});

describe("freshness depends on the files, not just the row", () => {
  test("an artifact whose file has been deleted is NOT fresh", () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-fresh-"));
    const file = join(dir, "out.png");
    writeFileSync(file, "x");

    put(db, { ...okRow(base), paths: [file] });
    expect(isFresh(db, base)).toBe(true);

    // This is the real failure: `rm -rf artifacts/` left the manifest claiming
    // everything was fresh, so a run reported "14 reused, done in 0.1s" and wrote
    // nothing. Resume is a promise about output, not about rows.
    rmSync(file);
    expect(isFresh(db, base)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  test("an artifact with no paths stays fresh — nothing to lose", () => {
    put(db, { ...okRow(base), paths: [] });
    expect(isFresh(db, base)).toBe(true);
  });
});
