/**
 * What an episode says about itself on YouTube, read from `final/youtube.md`: a heading each for the title, the
 * description, the chapters and the tags. Headings nobody asked for (sounds, notes to the owner) are not sent.
 */
export interface Chapter { readonly atMs: number; readonly name: string }
export interface PublishText { readonly title: string; readonly description: string; readonly chapters: ReadonlyArray<Chapter>; readonly tags: ReadonlyArray<string> }

/** "4:32", "1:02:03" or plain seconds, in ms. */
export function readTime(s: string): number | undefined {
  const m = /^(?:(?:(\d+):)?(\d{1,3}):)?(\d+(?:\.\d+)?)$/u.exec(s.trim());
  return m === null ? undefined : Math.round((Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3])) * 1000);
}
export function sayTime(ms: number): string {
  const s = Math.floor(ms / 1000), two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

export function readPublishText(md: string): PublishText {
  const part: Record<string, string> = {};
  for (const block of md.split(/^## /mu).slice(1)) {
    const [head = "", ...rest] = block.split("\n");
    part[head.toLowerCase().split(/[^a-z]/u)[0] ?? ""] ??= rest.join("\n").trim();
  }
  const chapters = (part["chapters"] ?? "").split("\n").flatMap((l): Chapter[] => {
    const m = /^([\d:]+)\s+(\S.*)$/u.exec(l.trim()), atMs = m === null ? undefined : readTime(m[1]!);
    return atMs === undefined ? [] : [{ atMs, name: m![2]!.trim() }];
  });
  return {
    title: (part["title"] ?? "").split("\n")[0]!.trim(), description: part["description"] ?? "", chapters,
    tags: (part["tags"] ?? "").split(/[,\n]/u).map((t) => t.trim()).filter((t) => t !== ""),
  };
}

export const withChapters = (t: PublishText): string =>
  [t.description, ...(t.chapters.length === 0 ? [] : [t.chapters.map((c) => `${sayTime(c.atMs)} ${c.name}`).join("\n")])].join("\n\n");

/** What YouTube would refuse or quietly ignore. A tag with a space in it is counted with its two quotes. */
export function textProblems(t: { title: string; description: string; tags: ReadonlyArray<string>; chapters?: ReadonlyArray<Chapter> }): string[] {
  const long = (s: string): number => [...s].length;
  const tags = t.tags.reduce((n, x) => n + long(x) + (x.includes(" ") ? 2 : 0), 0) + Math.max(0, t.tags.length - 1);
  const c = t.chapters ?? [];
  return [
    ...(t.title === "" ? ["there is no title"] : []),
    ...(long(t.title) > 100 ? [`the title is ${long(t.title)} characters; YouTube takes 100`] : []),
    ...(long(t.description) > 5000 ? [`the description is ${long(t.description)} characters; YouTube takes 5000`] : []),
    ...(/[<>]/u.test(t.title + t.description) ? ["YouTube refuses < and > in a title or a description"] : []),
    ...(tags > 500 ? [`the tags are ${tags} characters; YouTube takes 500`] : []),
    ...(c.length > 0 && (c.length < 3 || c[0]!.atMs !== 0 || c.some((x, i) => i > 0 && x.atMs - c[i - 1]!.atMs < 10_000))
      ? ["the chapters will not show: they start at 00:00, are three or more, and last 10 s or more each"] : []),
  ];
}
