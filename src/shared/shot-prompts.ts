/**
 * The system prompt that turns narration into shot descriptions.
 *
 * Lives in shared/ rather than beside the beats provider because prompt construction
 * is pure string building and two providers in one stage directory are siblings, which
 * `no-sibling-providers` rightly forbids importing across.
 */

/**
 * @param avoidFaces Keep identifiable faces out of generated shots.
 *
 * A diffusion model cannot be asked for a specific person. Ask fourteen shots for "a
 * young man" and you get fourteen different young men, which reads as a continuity
 * error in a film that is supposed to be about one person. Identity conditioning is
 * the real fix (FLUX Kontext ships in mflux and is not wired up yet); until then the
 * mitigation is the one documentary editors already use when they have no footage of
 * someone — frame away from the face.
 *
 * It matters that the instruction offers somewhere to GO. "No faces" on its own yields
 * fourteen empty streets, which is a different kind of monotony.
 *
 * Turn it off when a run supplies its own portraits for every beat: there is no
 * invented face to be inconsistent.
 */
export function shotSystemPrompt(avoidFaces: boolean): string {
  const base =
    "You turn narration into shot descriptions for a documentary editor. " +
    "Each description says what is ON SCREEN — subject, setting, light, framing. " +
    "Never include names, dialogue, on-screen text, or abstract ideas.";

  if (!avoidFaces) return base;

  return `${base} ` +
    "No identifiable face is ever the subject. Frame people from behind, in " +
    "silhouette, cropped at the shoulders, as hands or as a figure at distance — or " +
    "show the place and the objects instead of the person. Vary it: a run of empty " +
    "streets is as monotonous as a run of portraits.";
}
