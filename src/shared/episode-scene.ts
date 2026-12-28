import { z } from "zod";
import { type Episode, EpisodeScene, hashOf, shotIndex, speakerOf } from "@shared/episode.ts";
import { episodePrompt } from "@shared/episode-prompt.ts";
import { TALKS_IN } from "@shared/dialogue.ts";
import { loadSeries } from "@shared/series.ts";

/**
 * One scene as the film it is made as (ADR 0056). The brief is the film's "script": everything its shots are made from, so
 * a change to it is a new script, and one to another scene is not. `episode/scene` turns it into shots.
 */
const PictureFile = z.strictObject({ path: z.string(), hash: z.string().min(1) });
export const SceneBrief = z.strictObject({
  episode: z.string().min(1), title: z.string().min(1), style: z.string().min(1), language: z.string().min(1),
  scene: EpisodeScene,
  /** Speakers by voice. */
  speakers: z.record(z.string(), z.strictObject({ name: z.string().min(1), look: z.string().optional(), style: z.string().optional(), closeUp: PictureFile.optional() })),
  pictures: z.record(z.string(), PictureFile),
});
export type SceneBrief = z.infer<typeof SceneBrief>;

/** `paths: false` leaves out where the pictures are kept: what a scene is known by, on any disk. */
export function sceneBrief(e: Episode, n: number, pictures: Readonly<Record<string, string>>, o: { paths?: boolean; seriesRoot?: string } = {}): string {
  const scene = e.scenes.find((s) => s.n === n);
  if (scene === undefined) throw new Error(`there is no scene ${n} in ${e.id}`);
  const kept = (path: string): z.infer<typeof PictureFile> => ({ path: o.paths === false ? "" : path, hash: hashOf(path) });
  const file = (name: string): z.infer<typeof PictureFile> => {
    const path = pictures[name];
    if (path === undefined) throw new Error(`scene ${n}: there is no picture called ${name}`);
    return kept(path);
  };
  const series = loadSeries(e.series, o.seriesRoot);
  const speakers = Object.fromEntries([...new Set(scene.shots.flatMap((s) => s.voice ?? []))].map((voice) => {
    const name = speakerOf(e, voice, o.seriesRoot);
    const [own, cast] = [e.people[name], series.characters[name]];
    const look = own?.look ?? cast?.look, face = own?.picture === undefined ? cast?.pictures?.["face"] : undefined;
    const closeUp = own?.picture !== undefined ? file(own.picture) : face === undefined ? undefined : kept(face);
    return [voice, { name, ...(look === undefined ? {} : { look }), ...(cast?.voiceStyle === undefined ? {} : { style: cast.voiceStyle }), ...(closeUp === undefined ? {} : { closeUp }) }];
  }));
  return JSON.stringify(SceneBrief.parse({
    episode: e.id, title: e.title, style: series.style, language: e.language, scene, speakers,
    pictures: Object.fromEntries([...new Set(scene.shots.map((s) => s.picture))].map((name) => [name, file(name)])),
  }));
}

/** A scene's shots as the film's beats, with the pictures still where they are kept. */
export function sceneShots(b: SceneBrief) {
  const language = TALKS_IN[b.language] ?? "English";
  return b.scene.shots.map((s) => {
    const speaker = s.voice === undefined ? undefined : b.speakers[s.voice];
    const { path: start, hash } = b.pictures[s.picture]!;
    // By content: the episode may keep its own copy of the close-up the series has.
    const refs = s.kind !== "TALK" || speaker?.closeUp === undefined || speaker.closeUp.hash === hash ? [start] : [start, speaker.closeUp.path];
    const talks = s.line !== undefined && s.voice !== undefined;
    return {
      index: shotIndex(s.id), text: s.line ?? s.moves, refs, start,
      about: s.moves, prompt: episodePrompt({
        moves: s.moves, style: b.style, place: b.scene.place, sounds: s.sounds.join(", "), language,
        ...(speaker === undefined || s.kind !== "TALK" ? {} : { speaker: { name: speaker.name, look: speaker.look, closeUp: refs.length > 1 } }), line: s.kind === "TALK" ? s.line : undefined, emotion: s.emotion,
      }),
      ...(s.kind === "STILL" ? { still: true as const } : {}), ...(s.take === undefined ? {} : { take: s.take }), ...(s.seconds === undefined || talks ? {} : { seconds: s.seconds }),
      talk: !talks ? {} : {
        who: speaker!.name, voice: s.voice!, ...(speaker!.style === undefined ? {} : { style: speaker!.style }),
        ...(s.emotion === undefined ? {} : { emotion: s.emotion }), ...(s.intensity === undefined ? {} : { intensity: s.intensity }), ...(s.sound === undefined ? {} : { sound: s.sound }),
        ...(s.keys.length === 0 ? {} : { keys: s.keys }),
      },
    };
  });
}
