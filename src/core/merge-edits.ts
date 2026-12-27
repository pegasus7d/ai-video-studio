import { Edits } from "@core/edits.ts";

/**
 * The edits a run was made with, then the ones staged on it since.
 *
 * An edit after a render is rooted on the NEW run, but compose folds from the film as it
 * was first made; replaying only the new ops put back everything the render before had
 * changed. A caption keeps its first `was`: it is matched against the script's own words.
 */
export function mergeEdits(was: Edits, next: Edits): Edits {
  const shots = { ...was.shots };
  const captions = { ...was.captions };
  const titles = { ...was.titles };
  for (const [id, shot] of Object.entries(next.shots)) {
    if (shot.cut === true) { shots[id] = shot; delete captions[id]; delete titles[id]; }
    else if (shots[id]?.cut !== true) shots[id] = { ...shots[id], ...shot };
  }
  for (const [id, cues] of Object.entries(next.captions)) {
    const before = captions[id] ?? {};
    captions[id] = { ...before, ...Object.fromEntries(Object.entries(cues).map(([n, c]) => [n, { ...c, was: before[n]?.was ?? c.was }])) };
  }
  Object.assign(titles, next.titles);
  const overlays = [...(was.overlays ?? []), ...(next.overlays ?? [])];
  const clips = [...(was.clips ?? []), ...(next.clips ?? [])];
  const showCaptions = next.showCaptions ?? was.showCaptions;
  // Empty keys stay absent: this is hashed into compose's input.
  return Edits.parse({
    shots, captions,
    ...(overlays.length > 0 ? { overlays } : {}),
    ...(Object.keys(titles).length > 0 ? { titles } : {}),
    ...(clips.length > 0 ? { clips } : {}),
    ...(showCaptions === undefined ? {} : { showCaptions }),
  });
}
