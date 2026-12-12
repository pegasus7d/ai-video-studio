/**
 * The composition contract, adopted from HyperFrames and enforced here.
 *
 * We render the HTML ourselves rather than through their CLI — that is a separate
 * product with its own Chrome download, orchestrator and account — but the
 * contract is the valuable half and it is free to adopt. Its rules are precisely
 * what make a frame-by-frame render reproducible: if everything visible is a
 * function of timeline time, then seeking to frame 412 twice produces the same
 * pixels, and a render can be resumed, cached and compared.
 *
 * Each rule below is one we depend on. Every one of them was also, at some point,
 * broken by the builder in this repo — which had never been rendered by anything,
 * so nothing complained.
 */
export function contractProblems(html: string): string[] {
  const problems: string[] = [];

  for (const m of html.matchAll(/<script[^>]*\ssrc=["']([^"']+)["']/gu)) {
    const src = m[1] as string;
    if (/^https?:|^\/\//u.test(src)) {
      problems.push(
        `script loaded over the network (${src}). A render must not depend on the ` +
          "internet, or on whatever that URL serves today — vendor the file.",
      );
    }
  }

  // A timed element that is not a clip never appears or disappears: it is simply
  // always on screen. That is how 192 caption cues came to be stacked over every
  // shot for the whole video.
  for (const m of html.matchAll(/<(\w+)([^>]*\sdata-start=[^>]*)>/gu)) {
    const attrs = m[2] as string;
    if (!/class=["'][^"']*\bclip\b/u.test(attrs)) {
      problems.push(
        `a <${m[1] as string}> carries data-start but is not class="clip", so nothing ` +
          "shows or hides it — it will be visible for the whole video.",
      );
    }
    if (!/\sdata-duration=/u.test(attrs)) {
      problems.push(
        `a <${m[1] as string}> has data-start and no data-duration, so it has a ` +
          "beginning and no end.",
      );
    }
  }

  if (/(?<![/\w-])anime\.(?!umd\.)\w/u.test(html)) {
    problems.push(
      "a page script drives anime.js directly. Only window.__timeline() is paused and " +
        "undoes a set when seeking back (ADR 0027); anything else plays in real time or " +
        "depends on the order frames were sought, so every render comes out different.",
    );
  }

  if (!/window\.__timelines\s*(\.\w+|\[[^\]]+\])\s*=/u.test(html)) {
    problems.push(
      "no timeline registered on window.__timelines — the renderer has nothing to seek.",
    );
  }

  const banned: Array<[RegExp, string]> = [
    [/\bDate\.now\s*\(/u, "Date.now() — a frame must not depend on when it was rendered"],
    [/\bMath\.random\s*\(/u, "unseeded Math.random() — the same frame must come out twice"],
    [/\bsetTimeout\s*\(/u, "setTimeout — time passes by seeking, not by waiting"],
    [/\bsetInterval\s*\(/u, "setInterval — time passes by seeking, not by waiting"],
    [/\bfetch\s*\(/u, "fetch — a render must not depend on the network"],
    [/repeat:\s*-1|loop:\s*(true|-1|Infinity)/u, "an infinite repeat or loop has no defined value at a given time"],
  ];
  for (const [pattern, why] of banned) if (pattern.test(html)) problems.push(why);

  for (const m of html.matchAll(/\ssrc=["']\/(?!\/)([^"']*)["']/gu)) {
    problems.push(
      `asset path "/${m[1] as string}" starts with a slash. The page is loaded from a ` +
        "file URL, where a leading slash means the filesystem root.",
    );
  }

  return problems;
}
