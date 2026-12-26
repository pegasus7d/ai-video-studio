import { loadPack } from "@core/agent-pack.ts";
import { compose, type ComposedPrompt } from "@core/prompt.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import { checkImagePrompt, creatureIn, partIn, someoneIn } from "@shared/image-prompt-check.ts";
import { CAMERAS, loopingClips, PLACEMENTS, pickOf, SCALE, type SubjectAsset, type SubjectPick, TRAVELS } from "@shared/subject-library.ts";

/**
 * Which shots show a 3D subject, and the empty place drawn behind it (ADR 0033).
 *
 * The image model must not draw the animal too, so a cast shot's picture is its setting
 * only. And in a film with a cast animal, a shot left to the image model is where a
 * different one would appear: such a shot gets its setting alone.
 */
const CASTER = loadPack("agents", "caster");
export const casterHash = CASTER.hash;

/** One row of the reply; `line` is how it finds its shot. */
export interface CastItem { readonly line: number; readonly setting: string; readonly [field: string]: unknown }
/** What a shot becomes: its place, and who is drawn over it; or a kit shot to repaint and its whole picture (ADR 0039). None: it stays as it was. */
export interface CastShot { readonly subject?: SubjectPick; readonly setting?: string; readonly world?: { readonly shot: string; readonly motion: string }; readonly picture?: string }

interface Film {
  readonly topic: string; readonly lines: ReadonlyArray<string>; readonly pictures: ReadonlyArray<string>;
  readonly assets: ReadonlyArray<SubjectAsset>; readonly animals: boolean;
}

const castSchema = (assets: ReadonlyArray<SubjectAsset>): JsonSchema => ({
  type: "object",
  properties: { shots: { type: "array", items: {
    type: "object",
    properties: {
      line: { type: "integer" },
      asset: { type: "string", enum: [...assets.map((a) => a.id), "none"] },
      action: { type: "string", enum: [...new Set(assets.flatMap(loopingClips))] },
      camera: { type: "string", enum: [...CAMERAS] },
      placement: { type: "string", enum: [...PLACEMENTS] },
      scale: { type: "number", description: `${SCALE.min} to ${SCALE.max}` },
      travel: { type: "string", enum: [...TRAVELS] },
      setting: { type: "string", description: "the empty place, with no animal and nobody in it" },
    },
    required: ["line", "asset", "action", "camera", "placement", "scale", "travel", "setting"],
  } } },
  required: ["shots"],
});

/** A reply's usable rows; one that is not JSON has none, and each line is asked again. */
function castItems(raw: string): CastItem[] {
  try {
    const { shots } = JSON.parse(raw) as { shots?: unknown };
    return (Array.isArray(shots) ? shots : []).filter((s): s is CastItem => typeof s?.line === "number" && typeof s?.setting === "string");
  } catch { return []; }
}

/** The caster's question: every shot, or, with `only`, one of them again and why. */
function castPrompt(film: Film,
  only?: { index: number; why: string }): ComposedPrompt {
  const shot = (i: number) => `${i + 1}. "${film.lines[i]}" — picture: ${film.pictures[i]}`;
  return compose(CASTER.template, {
    run: { subject: film.topic, library: film.assets.map((a) => `- ${a.id} (${a.tags.join(", ")}): ${loopingClips(a).join(", ")}`).join("\n") },
    turn: { shots: only === undefined ? film.lines.map((_, i) => shot(i)).join("\n") : `Only this shot, one row:\n${shot(only.index)}\n\nThe last row was rejected: ${only.why}.` },
  });
}

const words = (tags: ReadonlyArray<string>) => new RegExp(`\\b(?:${tags.map((t) => t.replace(/[^\p{L}\p{N} -]/gu, "")).join("|")})\\b`, "iu");

/** Why a setting is refused, or undefined when it is one photograph of a place with nobody in it. */
export function checkSetting(setting: string, line: string, assets: ReadonlyArray<SubjectAsset>): string | undefined {
  const who = words(assets.flatMap((a) => a.tags)).exec(setting)?.[0] ?? someoneIn(setting);
  return who === undefined ? checkImagePrompt(setting, line) : `the setting names "${who}": describe only the place`;
}

/** Other views of a place the model gave twice: it repeats itself when asked again (measured, `cast` eval). */
const VIEWS = ["at dusk with long shadows, low angle", "in thick morning mist, seen from above", "under dark storm clouds, wide shot",
  "under a clear noon sky, seen from below", "in the last golden light, seen from far away"];
const HOUR = /\s+(?:at|in|under|before|after)\s+(?:the\s+|an?\s+)?(?:early\s+|late\s+)?(?:sunrise|sunset|dawn|dusk|noon|midday|midnight|night|morning|afternoon|evening|twilight)\b/giu;
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The picture prompt of an empty place. */
export const plateOf = (setting: string): string => `${setting.trim().replace(/[\s.,;]+$/u, "")}, empty scene, no animals`;

/**
 * The reply, matched to the shots by line number. `ask` asks one line again, once, with the
 * reason. A place still wrong borrows its nearest neighbour's; with none anywhere, the shot
 * keeps its own picture and gets no subject, since drawing both would show two animals.
 * A place an earlier shot already has gets another view (`VIEWS`).
 * `animals`: the film is about animals and no people, so an uncast shot loses its picture too,
 * unless that picture shows an animal the library lacks.
 */
export async function castSubjects(
  film: Omit<Film, "topic">,
  reply: ReadonlyArray<CastItem>,
  ask: (index: number, why: string) => Promise<CastItem | undefined>,
): Promise<CastShot[]> {
  const { assets } = film;
  const rows: Array<{ item: CastItem | undefined; pick: SubjectPick | undefined; setting: string | undefined }> = [];
  for (const [i, line] of film.lines.entries()) {
    let item = reply.find((r) => r.line === i + 1);
    const cast = (x: CastItem | undefined) => x !== undefined && pickOf(x, assets) !== undefined;
    const why = item === undefined ? "there was no row for this shot" : cast(item) ? checkSetting(item.setting, line, assets) : undefined;
    if (why !== undefined) item = (await ask(i, why)) ?? item;
    const ok = item !== undefined && checkSetting(item.setting, line, assets) === undefined;
    rows.push({ item, pick: pickOf(item, assets), setting: ok ? item!.setting : undefined });
  }

  const used = rows.flatMap((r) => (r.pick === undefined ? [] : [r.pick.asset]));
  if (used.length === 0) return rows.map(() => ({}));
  // One model per kind: assets sharing a tag are the same animal to a viewer, so the most used stands for all.
  const count = (id: string) => used.filter((u) => u === id).length;
  const by = new Map(assets.map((a) => [a.id, a]));
  const lead = (id: string) => [...new Set(used)].filter((o) => o === id || by.get(o)!.tags.some((t) => by.get(id)!.tags.includes(t)))
    .reduce((a, b) => (count(b) > count(a) ? b : a), id);
  const castTags = words([...new Set(used)].flatMap((id) => by.get(id)!.tags));
  const nearest = (i: number) => rows.map((r, j) => ({ s: r.setting, d: Math.abs(i - j) })).filter((x) => x.s !== undefined).sort((a, b) => a.d - b.d)[0]?.s;

  const star = used.reduce((a, b) => (count(b) > count(a) ? b : a));
  const seen = new Map<string, number>();
  /** The place, or, when an earlier shot has it, the same place in another light and framing. */
  const fresh = (place: string): string => {
    const n = seen.get(bare(place)) ?? 0;
    seen.set(bare(place), n + 1);
    return n === 0 ? place : `${place.split(",")[0]!.replace(HOUR, "").trim().replace(/[.;]+$/u, "")}, ${VIEWS[(n - 1) % VIEWS.length]}`;
  };
  return rows.map(({ item, pick: picked, setting }, i): CastShot => {
    const picture = film.pictures[i] ?? "";
    // Its own picture shows the animal, so the shot is about it whatever the row said.
    const pick = picked ?? (film.animals && (castTags.test(picture) || (partIn(picture) && creatureIn(picture) === undefined)) ? pickOf({ ...item, asset: star }, assets) : undefined);
    const other = !castTags.test(picture) && creatureIn(picture) !== undefined;
    if (pick === undefined && (!film.animals || other)) return {};
    const place = setting ?? nearest(i);
    if (place === undefined) return {};
    return pick === undefined ? { setting: fresh(place) } : { setting: fresh(place), subject: pickOf({ ...pick, asset: lead(pick.asset) }, assets)! };
  });
}

/** The whole cast of one film, asked of `say`: one call, and one more for each shot whose row was refused. */
export async function castFilm(film: Film, say: (call: { system: string; prompt: string; schema: JsonSchema; temperature: number; purpose: string }) => Promise<string>): Promise<CastShot[]> {
  const ask = async (only?: { index: number; why: string }) => {
    const { system, user } = castPrompt(film, only);
    return castItems(await say({ system, prompt: user, schema: castSchema(film.assets), temperature: CASTER.model.temperature, purpose: only === undefined ? "cast" : "cast:repair" }));
  };
  // Asked about one shot, a reply is that shot's row whatever number it wrote.
  return castSubjects(film, await ask(), async (index, why) => (await ask({ index, why }))[0]);
}
