import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** `bun run ui` served the page built before the last merge until somebody built it by hand. */
const script = resolve("scripts/ui-fresh.sh");
const repo = (builds = true) => {
  const dir = mkdtempSync(join(tmpdir(), "avs-ui-"));
  for (const d of ["ui/src", "public", "bin"]) mkdirSync(join(dir, d), { recursive: true });
  for (const f of ["ui/src/app.tsx", "ui/index.html", "ui/package.json", "ui/bun.lock", "ui/vite.config.ts", "public/index.html"]) writeFileSync(join(dir, f), "");
  writeFileSync(join(dir, "bin/bun"), `#!/bin/sh\necho "$@" >> "${dir}/calls"\n${builds ? "" : "exit 1\n"}`);
  chmodSync(join(dir, "bin/bun"), 0o755);
  const age = (f: string, s: number) => utimesSync(join(dir, f), s, s);
  for (const f of ["ui/src/app.tsx", "ui/src", "ui/index.html", "ui/package.json", "ui/bun.lock", "ui/vite.config.ts"]) age(f, 1000);
  age("public/index.html", 2000);
  const run = () => Bun.spawnSync(["bash", script], { cwd: dir, env: { PATH: `${dir}/bin:/usr/bin:/bin` } });
  return { dir, age, run, calls: () => (existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trim().split("\n") : []) };
};

test("a page newer than its source is served as it is", () => {
  const r = repo();
  expect(r.run().exitCode).toBe(0);
  expect(r.calls()).toEqual([]);
});

test.each(["ui/src/app.tsx", "ui/bun.lock"])("%s changed since: installed and built first", (f) => {
  const r = repo();
  r.age(f, 3000);
  expect(r.run().exitCode).toBe(0);
  expect(r.calls()).toEqual(["install --frozen-lockfile", "run build"]);
});

test("a build that fails says so and does not keep the studio from starting", () => {
  const r = repo(false);
  r.age("ui/src/app.tsx", 3000);
  const out = r.run();
  expect(out.exitCode).toBe(0);
  expect(out.stderr.toString()).toContain("did not build");
});
