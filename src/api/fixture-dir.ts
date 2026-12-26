import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { narrationLines } from "@shared/narration.ts";

/**
 * A typed topic, written as a fixture directory.
 *
 * The whole pipeline already reads this shape — the CLI resolves a `fixtureDir`, the
 * script provider grounds against `sources.md`, and `runs.topic`/`runs.sources` record
 * what was asked for. Inventing a second channel for the same thing is the drift this
 * repo keeps paying for, so a chat request becomes a directory rather than a new path
 * through the pipeline.
 *
 * Until this existed the UI hard-coded `fixtures/spiderman` and SpawnOptions carried
 * no topic at all, which is why every video so far has been about one of the two
 * directories that happened to be on disk.
 */
export interface FixtureRequest {
  readonly topic: string;
  /** Reference material. Without it a local model invents history confidently. */
  readonly sources?: string;
  /** The person's own narration, kept one sentence per line; the script stage reads it verbatim. */
  readonly narration?: string;
  /** The film's own series bible, made from the attached pictures (`attached-series.ts`); its pictures are in `images/`. */
  readonly series?: string;
  /** How a painted film is painted (ADR 0043): `preview` or `final`. In the fixture, so a redo keeps it. */
  readonly quality?: "preview" | "final";
}

export async function writeFixture(dir: string, req: FixtureRequest): Promise<void> {
  const topic = req.topic.trim();
  if (topic === "") throw new Error("a topic is required to start a run");

  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "topic.txt"), topic);

  // Absent, not empty. The script provider switches grounding on when the string is
  // non-empty, so an empty file and no file mean different things downstream.
  const sources = req.sources?.trim() ?? "";
  if (sources !== "") await writeFile(join(dir, "sources.md"), sources);
}

/**
 * The same, synchronously.
 *
 * `spawnRun` answers 202 and returns without awaiting, so the fixture has to exist
 * before the child process starts rather than at some point after it. Making the
 * route await would put a disk write on the path of a call whose whole point is to
 * return at once.
 */
export function writeFixtureSync(dir: string, req: FixtureRequest): void {
  const topic = req.topic.trim();
  if (topic === "") throw new Error("a topic is required to start a run");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "topic.txt"), topic);
  const sources = req.sources?.trim() ?? "";
  if (sources !== "") writeFileSync(join(dir, "sources.md"), sources);
  const narration = narrationLines(req.narration ?? "");
  if (narration !== "") writeFileSync(join(dir, "narration.txt"), `${narration}\n`);
  if (req.series !== undefined) writeFileSync(join(dir, "series.yaml"), req.series);
  if (req.quality !== undefined) writeFileSync(join(dir, "quality.txt"), req.quality);
}
