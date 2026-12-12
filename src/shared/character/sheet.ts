import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PortraitRig } from "@shared/character/rig.ts";
import { NO_TEXT_TAIL } from "@shared/no-text.ts";

/**
 * A presenter's character sheet, made once per channel (ADR 0026) into
 * `characters/<id>/sheet/`: the front view by FLUX.2-klein-4B text-to-image from the
 * rig's generic prompt and seed, then every pose by FLUX.2-klein-4B EDIT mode with the
 * front view as its reference — the reference is what keeps it the same person.
 *
 * Only the 4B build: its weights are Apache-2.0; the 9B is non-commercial.
 */
const MODEL = ["--model", "mflux-community/flux2-klein-4b-mflux-q4", "--base-model", "flux2-klein-4b", "--steps", "4"];
const SAME = "the same character as in the reference image, identical face, hair, skin tone and clothes, same lighting and plain background; ";

export interface SheetCommand { readonly pose: string; readonly out: string; readonly argv: ReadonlyArray<string> }

export function sheetCommands(rig: PortraitRig, bin: string): SheetCommand[] {
  const size = ["--width", String(rig.size), "--height", String(rig.size)];
  const front = rig.portraitPath;
  return [
    { pose: "front", out: front, argv: [join(bin, "mflux-generate-flux2"), ...MODEL, ...size,
      "--seed", String(rig.seed), "--prompt", rig.prompt + NO_TEXT_TAIL, "--output", front] },
    ...Object.entries(rig.poses).map(([pose, change], i) => {
      const out = join(rig.dir, "sheet", `${pose}.png`);
      return { pose, out, argv: [join(bin, "mflux-generate-flux2-edit"), ...MODEL, ...size,
        "--seed", String(rig.seed + i + 1), "--image-paths", front, "--prompt", SAME + change + NO_TEXT_TAIL, "--output", out] };
    }),
  ];
}

/**
 * Runs the commands in order, skipping an image already on disk unless `force`, and
 * records what made each one in `sheet/sheet.json`. Heavy: one FLUX at a time.
 */
export async function makeSheet(rig: PortraitRig, bin: string, force: boolean, say: (s: string) => void): Promise<number> {
  await mkdir(join(rig.dir, "sheet"), { recursive: true });
  const made: Array<{ pose: string; file: string; seconds: number | null; argv: ReadonlyArray<string> }> = [];
  for (const c of sheetCommands(rig, bin)) {
    if (!force && existsSync(c.out)) {
      say(`${c.pose}: kept ${c.out}`);
      made.push({ pose: c.pose, file: c.out, seconds: null, argv: c.argv });
      continue;
    }
    const t0 = performance.now();
    const p = Bun.spawn([...c.argv], { stdout: "inherit", stderr: "inherit" });
    if ((await p.exited) !== 0) { say(`${c.pose}: mflux failed (exit ${p.exitCode})`); return 1; }
    const seconds = Math.round((performance.now() - t0) / 100) / 10;
    say(`${c.pose}: ${c.out} in ${seconds} s`);
    made.push({ pose: c.pose, file: c.out, seconds, argv: c.argv });
  }
  await writeFile(join(rig.dir, "sheet", "sheet.json"), JSON.stringify({
    model: "mflux-community/flux2-klein-4b-mflux-q4", licence: "Apache-2.0 (black-forest-labs/FLUX.2-klein-4B)",
    prompt: rig.prompt, seed: rig.seed, made,
  }, null, 2));
  return 0;
}
