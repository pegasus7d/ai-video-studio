import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { stringify } from "yaml";
import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import { compose } from "@core/prompt.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { look } from "@shared/ollama-look.ts";
import { evict, hasModel, isUp } from "@shared/ollama.ts";

/**
 * The pictures a message carried, as the series bible of the one film it asks for (ADR 0043):
 * each is a character or a place. The file's name is what it is called, and the picture model
 * says which of the two it is and what must stay the same. Done before the run starts, so a
 * film with nobody in it, or nowhere to be, costs a sentence and not a GPU.
 */
const READER = loadPack("agents", "series-reader");
const words = { type: "string" } as const;
const one = (...of: string[]) => ({ type: "string", enum: of }) as const;
const object = (properties: Record<string, JsonSchema>): JsonSchema => ({ type: "object", properties, required: Object.keys(properties) });
const NAMED = object({ named: one("someone", "somewhere", "unclear") });
const PLACE = object({ kind: words, look: words, layout: words });
const EITHER = object({ what: one("character", "place"), kind: words, look: words, layout: words });
const Named = z.object({ named: z.enum(["someone", "somewhere", "unclear"]) });
const Seen = z.object({ what: z.enum(["character", "place"]).default("place"), kind: z.string().trim().min(1), look: z.string().trim().min(1), layout: z.string().trim() });
/** The long side it is shown at, as the picture judge does. */
const SIDE = 1024;

export type AttachedSeries = { readonly ok: true; readonly bible: string; readonly said: string } | { readonly ok: false; readonly reason: string };

const parts = (stem: string) => stem.split(/[^\p{L}\p{N}]+/u).filter((p) => p !== "");

/** What the story calls it, so the planner knows who is meant; else the file's own words. */
export function nameOf(stem: string, story: string): string {
  const p = parts(stem);
  const told = p.length === 0 ? undefined : new RegExp(String.raw`(?<![\p{L}\p{N}])${p.join(String.raw`[\s_-]*`)}(?![\p{L}\p{N}])`, "iu").exec(story)?.[0];
  return told ?? p.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export async function attachedSeries(files: ReadonlyArray<string>, story: string): Promise<AttachedSeries> {
  const pictures = files.map((path) => { const stem = basename(path, extname(path)); return { path, stem, name: nameOf(stem, story) }; });
  const twice = pictures.find((p, i) => pictures.findIndex((q) => q.name.toLowerCase() === p.name.toLowerCase()) !== i);
  if (twice !== undefined) return { ok: false, reason: `Two of the pictures are called ${twice.name}. Give each its own file name: it is what the film calls them.` };
  if (!(await isUp()) || !(await hasModel(READER.model.id))) return { ok: false, reason: `I cannot look at your pictures: Ollama is not running, or ${READER.model.id} is not in it.` };

  const characters: Record<string, object> = {}, places: Record<string, object> = {};
  try {
    for (const p of pictures) {
      const name = parts(p.stem).join(" ");
      const ask = async (system: string, prompt: string, schema: JsonSchema, images: string[]) =>
        JSON.parse(await look({ model: READER.model.id, system, prompt, purpose: "series", schema, images })) as unknown;
      // The name by itself, before the picture is shown: with it, a play park with two children in it was a character.
      const { named } = Named.parse(await ask(READER.snippets["name"] ?? "", `The file is called: ${name}`, NAMED, []));
      const { system, user } = compose(READER.template, { run: {}, turn: { name, story } });
      const picked = [await shown(p.path)];
      const seen = Seen.parse(named === "somewhere" ? await ask(READER.snippets["place"] ?? "", "Describe the place.", PLACE, picked) : await ask(system, user, EITHER, picked));
      const picture = `images/${basename(p.path)}`;
      if (named === "someone" || (named === "unclear" && seen.what === "character")) characters[p.name] = { picture, kind: seen.kind, role: "as the story says", look: seen.look, ignore: "the background and any repeated poses of the picture" };
      else places[parts(p.stem).join("-").toLowerCase()] = { picture, what: seen.kind, look: seen.look, layout: seen.layout === "" ? "as in the picture" : seen.layout, ignore: "anybody in the picture; use only the place" };
    }
  } catch (err) {
    return { ok: false, reason: `I could not read your pictures: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    await evict(READER.model.id); // the shot planner needs the memory next
  }

  const [who, where] = [Object.keys(characters), Object.keys(places).map((n) => n.replaceAll("-", " "))];
  if (where.length === 0) return { ok: false, reason: `I see ${list(who)}, but no picture of the place. Attach one of where it happens, and send it again with the others.` };
  if (who.length === 0) return { ok: false, reason: `I see ${list(where)}, but no picture of a character. Attach one of who is in it, and send it again with the others.` };
  const style = "a stylized 3D animated film with soft light, clean saturated colors and smooth, weighty, expressive character motion; everybody looks as in their picture";
  return { ok: true, bible: stringify({ id: "attached", style, characters, places }), said: `${list(who)} in ${list(where)}` };
}

/** The picture as the model is shown it: a jpg, base64. */
async function shown(path: string): Promise<string> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const dir = await mkdtemp(join(tmpdir(), "avs-series-"));
  try {
    const jpg = join(dir, "look.jpg");
    await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", path, "-vf", `scale='min(iw,${SIDE})':'min(ih,${SIDE})':force_original_aspect_ratio=decrease`, "-frames:v", "1", "-q:v", "3", jpg]);
    return (await readFile(jpg)).toString("base64");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
