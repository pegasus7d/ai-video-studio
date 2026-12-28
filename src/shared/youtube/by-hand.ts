/** What YouTube's API has no call for (ADR 0057): said wherever somebody might wait for it to happen. */
export const BY_HAND = [
  { what: "Pin a comment", where: "on the video's page, once your comment is there" },
  { what: "End screens", where: "Studio > the video > Editor > End screen" },
  { what: "A Short's related video", where: "Studio > the Short > Details > Related video" },
  { what: "Automatic dubbing for the channel", where: "Studio > Settings > Upload defaults > Advanced" },
  { what: "The Home tab's layout", where: "Studio > Customisation > Home tab" },
  { what: "Collaborators", where: "Studio > the video > Details > Collaboration" },
  { what: "The channel's name and handle", where: "Studio > Customisation > Profile" },
  { what: "Click-through rate of a thumbnail", where: "Studio > the video > Analytics > Reach" },
] as const;
export const checklist = (only: (what: string) => boolean = () => true): string =>
  ["By hand, in YouTube (its API has no call for these):", ...BY_HAND.filter((b) => only(b.what)).map((b) => `  [ ] ${b.what}: ${b.where}`)].join("\n");
