import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { runOrThrow } from "@core/sidecar.ts";
import type { Look } from "@shared/shorts/reframe.ts";

/** Faces by Apple's Vision (`sidecars/faces.swift`), built once into `.cache/` with the Mac's own compiler. */
const SOURCE = "sidecars/faces.swift";
const Boxes = z.array(z.object({ x: z.number(), w: z.number() }));
const Looks = z.array(z.object({ faces: Boxes, people: Boxes }));
export type FindFaces = (video: string, times: ReadonlyArray<number>) => Promise<Look[]>;

async function tool(): Promise<string> {
  const to = resolve(".cache", `faces-${hashBytes(readFileSync(SOURCE)).slice(0, 12)}`);
  if (existsSync(to)) return to;
  mkdirSync(resolve(".cache"), { recursive: true });
  const making = `${to}.${process.pid}`;
  try { await runOrThrow("swiftc", ["-O", SOURCE, "-o", making], { timeoutMs: 180_000 }); }
  catch (err) { throw new Error(`the face finder could not be built (it needs \`xcode-select --install\`): ${err instanceof Error ? err.message : String(err)}`, { cause: err }); }
  renameSync(making, to);
  return to;
}

export const findFaces: FindFaces = async (video, times) => {
  if (times.length === 0) return [];
  const { stdout } = await runOrThrow(await tool(), [], { stdin: JSON.stringify({ video: resolve(video), times }), timeoutMs: 300_000 });
  return Looks.parse(JSON.parse(stdout));
};
