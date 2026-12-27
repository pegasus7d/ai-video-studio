import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-db-"));
afterAll(() => { rmSync(dir, { recursive: true }); });

test("the manifest opens on a fresh checkout, where its folder is not there yet", () => {
  const path = join(dir, "artifacts", "manifest.db");
  createDb(path);
  expect(existsSync(path)).toBe(true);
});
