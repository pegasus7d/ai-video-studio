import type { MiddlewareHandler } from "hono";

/**
 * Only the studio's own page may ask for these (ADR 0057). The server listens on this Mac alone and asks nobody who they
 * are, so any web page open in the same browser could post to it, and here that would reach the owner's channel.
 */
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/u;
export const ownPageOnly: MiddlewareHandler = async (c, next) => {
  const host = c.req.header("host") ?? new URL(c.req.url).host, origin = c.req.header("origin"), site = c.req.header("sec-fetch-site");
  const own = LOCAL.test(host) && (origin === undefined || (URL.canParse(origin) && LOCAL.test(new URL(origin).host))) && (site === undefined || site === "same-origin" || site === "none" || site === "same-site");
  return own ? await next() : c.json({ error: "Only the studio's own page can do this." }, 403);
};
