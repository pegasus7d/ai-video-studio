#!/usr/bin/env bun
/**
 * Downloads the Poly Haven scans and skies named in `models/blender/assets.yaml` (`scans:`),
 * through its public API: no login, every asset CC0 (polyhaven.com/license). Files already
 * there with the right md5 are kept. Nothing is fetched when the total would pass --max-mb.
 *
 *   AVS_BLENDER_ASSETS=<folder> bun run scripts/fetch-polyhaven.ts [--max-mb 1000]
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";

interface Remote { url: string; size: number; md5: string }
interface Model extends Remote { include?: Record<string, Remote> }

const at = process.argv.indexOf("--max-mb");
const maxMB = at < 0 ? 1000 : Number(process.argv[at + 1]);
const dir = resolve(process.env["AVS_BLENDER_ASSETS"] ?? "models/blender");
const library = parse(readFileSync("models/blender/assets.yaml", "utf8")) as { scans: Record<string, { file: string }> };
const get = (url: string) => fetch(url, { headers: { "User-Agent": "polyhaven-fetch/1.0" } });

const want: Array<Remote & { to: string }> = [];
for (const [id, scan] of Object.entries(library.scans)) {
  const res = /_(\d+k)\.(gltf|hdr)$/u.exec(scan.file);
  if (!scan.file.includes("/polyhaven/") || res === null) continue;
  const [, size, kind] = res as unknown as [string, string, "gltf" | "hdr"];
  const files = await (await get(`https://api.polyhaven.com/files/${id}`)).json() as Record<string, Record<string, Record<string, Model>>>;
  const main = files[kind === "hdr" ? "hdri" : "gltf"]?.[size]?.[kind];
  if (main === undefined) throw new Error(`Poly Haven has no ${id} at ${size} as ${kind}`);
  const to = join(dir, scan.file);
  want.push({ ...main, to });
  const small = files["hdri"]?.["2k"]?.["hdr"];   // a sky's small copy: for previews, and to find its sun
  if (kind === "hdr" && small !== undefined) want.push({ ...small, to: to.replace(/_\d+k\.hdr$/u, "_2k.hdr") });
  for (const [name, f] of Object.entries(main.include ?? {})) {
    if (name.startsWith("/") || name.split("/").includes("..")) throw new Error(`${id}: unsafe path ${name}`);
    want.push({ ...f, to: join(dirname(to), name) });
  }
}
const totalMB = want.reduce((s, f) => s + f.size, 0) / 1e6;
console.log(`${want.length} files, ${totalMB.toFixed(0)} MB`);
if (!(totalMB <= maxMB)) throw new Error(`that is over --max-mb ${maxMB}`);

const md5 = (b: Uint8Array) => createHash("md5").update(b).digest("hex");
for (const f of want) {
  if (existsSync(f.to) && md5(readFileSync(f.to)) === f.md5) continue;
  const body = new Uint8Array(await (await get(f.url)).arrayBuffer());
  if (md5(body) !== f.md5) throw new Error(`${f.url}: the file does not match its md5`);
  await mkdir(dirname(f.to), { recursive: true });
  await writeFile(`${f.to}.part`, body);
  await rename(`${f.to}.part`, f.to);
  console.log(f.to);
}
