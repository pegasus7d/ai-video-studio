/**
 * What flows along a wire (ADR 0049), by the kind that makes it. A *pass* takes one medium and
 * gives the same one back, so it can stand where the thing it repainted stood.
 */
export type Medium = "picture" | "clip" | "sound";

export const MAKES: Readonly<Record<string, Medium>> = { image: "picture", video: "clip", finish: "clip", tts: "sound", music: "sound", sfx: "sound" };
export const PASSES: Readonly<Record<string, Medium>> = { finish: "clip" };
/** The field of a kind's output that holds the file. */
export const FIELD: Readonly<Record<Medium, string>> = { picture: "imagePath", clip: "clipPath", sound: "audioPath" };
